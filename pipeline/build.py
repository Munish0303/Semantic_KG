"""Build the semantic plant knowledge graph in a local Neo4j with n10s, then (optionally) copy it to Neo4j Aura.

    docker compose up -d                      # Neo4j 5 + n10s + APOC on bolt://localhost:7689
    python pipeline/build.py                  # build + validate locally, write lib/generated/*.json
    python pipeline/build.py --push           # ... and copy the finished graph to Aura (AURA_URI etc. in .env.local)

Steps
  1. Reset the database and configure n10s (handleVocabUris IGNORE: RDF local names become labels/properties).
  2. Load the unchanged ISA-88 base graph (data/graph.json: 267 nodes, 880 relationships) + simulated extensions
     (roles, documents, device models, bill of materials). Every data node gets a `uri`.
  3. Import the OWL/SKOS ontology (ontology/plant.ttl) with n10s.rdf.import.inline -> it becomes part of the graph.
  4. Post-process: names, language-split labels, :Capability label, inherited capability parameter rules,
     REQUIRES edges derived from the PhaseType vocabulary, PROVIDES edges with limits.
  5. Run n10s inference procedures (nodesLabelled / nodesInCategory) as checks.
  6. Import ontology/shapes.ttl with n10s and validate; run the Cypher rules (ontology/rules.json);
     write every finding back as (:Violation)-[:FOCUS_NODE]->(node).
  7. Export: lib/generated/build.json (stats, n10s results), lib/generated/shapes.json (for the change gate),
     export/plant-graph.ttl (RDF export of the data graph via n10s).
  8. --push: copy all non-n10s-internal nodes and relationships to Aura.
"""
import argparse
import json
import os
import re
import shutil
import sys
import time
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

import rdflib
from neo4j import GraphDatabase

ROOT = Path(__file__).resolve().parent.parent
GEN = ROOT / "lib" / "generated"
EXPORT = ROOT / "export"
DATA_NS = "http://example.org/plant/data/"
ONTO_NS = "http://example.org/plant#"
LOCAL = ("bolt://localhost:7689", "neo4j", "semantic-layer")
ISO = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$")
INTERNAL_LABELS = {"_GraphConfig", "_NsPrefDef", "_n10sValidatorConfig", "_MapNs", "_MapDef"}
SH = rdflib.Namespace("http://www.w3.org/ns/shacl#")
RDFS = rdflib.RDFS


def env_file():
    """Read .env.local (KEY=VALUE) without printing anything."""
    p = ROOT / ".env.local"
    out = {}
    if p.exists():
        for line in p.read_text(encoding="utf-8").splitlines():
            if "=" in line and not line.lstrip().startswith("#"):
                k, v = line.split("=", 1)
                out[k.strip()] = v.strip().strip('"')
    return out


def conv(v):
    if isinstance(v, str) and ISO.match(v):
        return datetime.fromisoformat(v.replace("Z", "+00:00"))
    return v


def clean_props(props):
    return {k: conv(v) for k, v in props.items() if v is not None}


def uri_for(key):
    label, ident = key.split(":", 1)
    return DATA_NS + label + "/" + ident


def run(s, q, **params):
    return s.run(q, **params).data()


# ------------------------------------------------------------------------------------------------------
def reset_and_configure(s):
    run(s, "MATCH (n) DETACH DELETE n")
    for c in run(s, "SHOW CONSTRAINTS YIELD name"):
        run(s, f"DROP CONSTRAINT `{c['name']}`")
    for i in run(s, "SHOW INDEXES YIELD name, type WHERE type <> 'LOOKUP'"):
        run(s, f"DROP INDEX `{i['name']}` IF EXISTS")
    run(s, "CREATE CONSTRAINT n10s_unique_uri FOR (r:Resource) REQUIRE r.uri IS UNIQUE")
    run(s, """CALL n10s.graphconfig.init({
        handleVocabUris: 'IGNORE', handleMultival: 'ARRAY', keepLangTag: true,
        multivalPropList: ['http://www.w3.org/2000/01/rdf-schema#label',
                           'http://www.w3.org/2004/02/skos/core#altLabel',
                           'http://example.org/plant#pattern',
                           'http://example.org/plant#avoidTerm']})""")


def load_base(s):
    g = json.loads((ROOT / "data" / "graph.json").read_text(encoding="utf-8"))
    by_labels = {}
    for n in g["nodes"]:
        by_labels.setdefault(tuple(n["labels"]), []).append(
            {"key": n["key"], "props": {**clean_props(n["props"]), "uri": uri_for(n["key"])}})
    run(s, "CREATE INDEX data_key IF NOT EXISTS FOR (n:_Data) ON (n._key)")
    for labels, rows in by_labels.items():
        lab = ":".join(f"`{l}`" for l in labels)
        run(s, f"UNWIND $rows AS r CREATE (n:{lab}:_Data) SET n = r.props, n._key = r.key", rows=rows)
    by_type = {}
    for r in g["relationships"]:
        by_type.setdefault(r["type"], []).append({"a": r["start"], "b": r["end"], "props": clean_props(r["props"])})
    for t, rows in by_type.items():
        run(s, f"""UNWIND $rows AS r MATCH (a:_Data {{_key: r.a}}), (b:_Data {{_key: r.b}})
                   CREATE (a)-[x:`{t}`]->(b) SET x = r.props""", rows=rows)
    return len(g["nodes"]), len(g["relationships"])


def load_extensions(s):
    ext = json.loads((ROOT / "data" / "extensions.json").read_text(encoding="utf-8"))
    dm = [{"key": f"DeviceModel:{m['id']}", "props": {**m, "uri": uri_for(f"DeviceModel:{m['id']}")}}
          for m in ext["deviceModels"]]
    run(s, "UNWIND $rows AS r CREATE (n:DeviceModel:_Data) SET n = r.props, n._key = r.key", rows=dm)
    run(s, """MATCH (d:PhysicalDevice), (m:DeviceModel {id: d.model}) CREATE (d)-[:OF_MODEL]->(m)""")

    roles = [{"key": f"Role:{r['id']}", "props": {k: v for k, v in r.items() if k != "responsibleFor"} |
              {"uri": uri_for(f"Role:{r['id']}")}, "targets": r["responsibleFor"]} for r in ext["roles"]]
    run(s, """UNWIND $rows AS r CREATE (n:Role:_Data) SET n = r.props, n._key = r.key
              WITH n, r UNWIND r.targets AS t MATCH (x:_Data {_key: t}) CREATE (n)-[:RESPONSIBLE_FOR]->(x)""",
        rows=roles)
    docs = [{"key": f"Document:{d['id']}", "props": {k: v for k, v in d.items() if k != "describes"} |
             {"uri": uri_for(f"Document:{d['id']}")}, "targets": d["describes"]} for d in ext["documents"]]
    run(s, """UNWIND $rows AS r CREATE (n:Document:_Data) SET n = r.props, n._key = r.key
              WITH n, r UNWIND r.targets AS t MATCH (x:_Data {_key: t}) CREATE (n)-[:DESCRIBES]->(x)""",
        rows=docs)
    run(s, """UNWIND $rows AS r MATCH (ph:Phase {id: r.phase}), (m:Material {id: r.material})
              CREATE (ph)-[:USES_MATERIAL {qtyKg: r.qtyKg}]->(m)""", rows=ext["usesMaterial"])
    # sanity: every target resolved
    n_rf = run(s, "MATCH ()-[r:RESPONSIBLE_FOR]->() RETURN count(r) AS c")[0]["c"]
    n_ds = run(s, "MATCH ()-[r:DESCRIBES]->() RETURN count(r) AS c")[0]["c"]
    exp_rf = sum(len(r["responsibleFor"]) for r in ext["roles"])
    exp_ds = sum(len(d["describes"]) for d in ext["documents"])
    assert (n_rf, n_ds) == (exp_rf, exp_ds), f"unresolved targets: {n_rf}/{exp_rf}, {n_ds}/{exp_ds}"
    return ext


def import_ontology(s, ext):
    ttl = (ROOT / "ontology" / "plant.ttl").read_text(encoding="utf-8")
    res = run(s, "CALL n10s.rdf.import.inline($ttl, 'Turtle') YIELD terminationStatus, triplesLoaded, "
                 "triplesParsed, extraInfo RETURN *", ttl=ttl)[0]
    assert res["terminationStatus"] == "OK", res
    # names + language-split labels (keepLangTag stores "text@en")
    run(s, f"""MATCH (r:Resource) WHERE r.uri STARTS WITH '{ONTO_NS}' SET r.name = split(r.uri, '#')[1]""")
    run(s, """MATCH (r:Resource)
        WITH r, [x IN coalesce(r.label, []) WHERE x ENDS WITH '@en' | left(x, size(x) - 3)] AS en,
                [x IN coalesce(r.label, []) WHERE x ENDS WITH '@de' | left(x, size(x) - 3)] AS de,
                [x IN coalesce(r.altLabel, []) WHERE x ENDS WITH '@en' | left(x, size(x) - 3)] AS aen,
                [x IN coalesce(r.altLabel, []) WHERE x ENDS WITH '@de' | left(x, size(x) - 3)] AS ade
        SET r.labelEn = head(en), r.labelDe = head(de), r.synonymsEn = aen, r.synonymsDe = ade""")
    for prop in ("definition", "comment", "reading", "scopeNote", "description"):
        run(s, f"""MATCH (r:Resource) WHERE r.{prop} IS NOT NULL AND r.{prop} =~ '.*@[a-z]{{2}}$'
                   SET r.{prop} = left(r.{prop}, size(r.{prop}) - 3)""")
    # capability taxonomy -> :Capability, with inherited parameter rules materialised (nearest ancestor wins)
    run(s, """MATCH (c:Class)-[:subClassOf*0..]->(:Class {name: 'ProcessCapability'}) SET c:Capability""")
    run(s, """MATCH p = (c:Capability)-[:subClassOf*1..]->(a:Capability)
              WHERE c.requirementParameter IS NULL AND a.requirementParameter IS NOT NULL
              WITH c, a ORDER BY length(p) WITH c, collect(a)[0] AS a
              SET c.requirementParameter = a.requirementParameter, c.limitProperty = a.limitProperty,
                  c.comparison = a.comparison, c.ruleInheritedFrom = a.name""")
    # PROVIDES with limits (data) and REQUIRES derived from the ontology's PhaseType vocabulary
    for p in ext["provides"]:
        n = run(s, """MATCH (em:EquipmentModule {id: $em}), (c:Capability {name: $cap})
                      CREATE (em)-[x:PROVIDES]->(c) SET x = $props RETURN count(*) AS c""",
                em=p["em"], cap=p["capability"], props=p["props"])[0]["c"]
        assert n == 1, p
    run(s, """MATCH (ph:Phase), (pt:Concept {notation: ph.type})-[:inScheme]->(:ConceptScheme {name: 'PhaseType'}),
                    (pt)-[:requiresCapability]->(cap:Capability)
              CREATE (ph)-[:REQUIRES {derivedFrom: 'PhaseType/' + pt.notation}]->(cap)""")
    n_req = run(s, "MATCH (:Phase)-[r:REQUIRES]->() RETURN count(r) AS c")[0]["c"]
    assert n_req == 8, n_req
    return res


def n10s_inference(s):
    checks = [
        ("Nodes of an abstract class: every ProceduralElement (no such label exists in the data)",
         "CALL n10s.inference.nodesLabelled('ProceduralElement', {catLabel: 'Class', catNameProp: 'name', "
         "subCatRel: 'subClassOf'}) YIELD node RETURN [l IN labels(node) WHERE NOT l IN ['_Data', 'Equipment']][0] AS label, count(*) AS nodes ORDER BY label"),
        ("Equipment modules that can mix (provide MixingCapability or any subclass)",
         "MATCH (c:Class {name: 'MixingCapability'}) CALL n10s.inference.nodesInCategory(c, {inCatRel: 'PROVIDES', "
         "subCatRel: 'subClassOf'}) YIELD node RETURN node.id AS equipment_module ORDER BY equipment_module"),
        ("Equipment modules for thermal processing (ThermalCapability and subclasses)",
         "MATCH (c:Class {name: 'ThermalCapability'}) CALL n10s.inference.nodesInCategory(c, {inCatRel: 'PROVIDES', "
         "subCatRel: 'subClassOf'}) YIELD node RETURN DISTINCT node.id AS equipment_module ORDER BY equipment_module"),
        ("Equipment modules that can homogenise (HighShearMixing only: the reactor's agitator does NOT qualify)",
         "MATCH (c:Class {name: 'HighShearMixing'}) CALL n10s.inference.nodesInCategory(c, {inCatRel: 'PROVIDES', "
         "subCatRel: 'subClassOf'}) YIELD node RETURN node.id AS equipment_module ORDER BY equipment_module"),
    ]
    out = []
    for title, q in checks:
        rows = run(s, q)
        out.append({"title": title, "cypher": q, "rows": rows})
        print(f"  n10s inference: {title}: {rows}")
    return out


def shapes_meta():
    """rdflib pass over shapes.ttl: messages per (target, path, constraint) + JSON shapes for the change gate."""
    g = rdflib.Graph().parse(ROOT / "ontology" / "shapes.ttl")
    local = lambda u: str(u).split("#")[-1]
    shapes, lookup = [], {}
    for node_shape in g.subjects(rdflib.RDF.type, SH.NodeShape):
        target = local(g.value(node_shape, SH.targetClass))
        for ps in g.objects(node_shape, SH.property):
            path = g.value(ps, SH.path)
            inverse = False
            if isinstance(path, rdflib.BNode):
                path, inverse = g.value(path, SH.inversePath), True
            sev = g.value(ps, SH.severity)
            item = {"target": target, "path": local(path), "inverse": inverse,
                    "severity": local(sev) if sev else "Violation",
                    "message": str(g.value(ps, RDFS.comment) or "")}
            for key in ("minCount", "maxCount", "minLength", "minInclusive", "pattern"):
                v = g.value(ps, SH[key])
                if v is not None:
                    item[key] = v.toPython()
            for key in ("class", "datatype"):
                v = g.value(ps, SH[key])
                if v is not None:
                    item[key] = local(v)
            lst = g.value(ps, SH["in"])
            if lst is not None:
                item["in"] = [x.toPython() for x in rdflib.collection.Collection(g, lst)]
            shapes.append(item)
            lookup[(target, item["path"])] = item
    return shapes, lookup


def validate(s, lookup):
    ttl = (ROOT / "ontology" / "shapes.ttl").read_text(encoding="utf-8")
    run(s, "CALL n10s.validation.shacl.import.inline($ttl, 'Turtle') YIELD target RETURN count(*) AS c", ttl=ttl)
    listed = run(s, "CALL n10s.validation.shacl.listShapes() YIELD target, propertyOrRelationshipPath, param, value "
                    "RETURN target, propertyOrRelationshipPath AS path, param, value")
    rows = run(s, "CALL n10s.validation.shacl.validate() YIELD focusNode, nodeType, propertyShape, offendingValue, "
                  "resultPath, severity, resultMessage RETURN *")
    findings = []
    for r in rows:
        meta = lookup.get((r["nodeType"], r["resultPath"]), {})
        findings.append({
            "source": "SHACL", "shape": f"{r['nodeType']}.{r['resultPath']}",
            "constraint": r["propertyShape"].split("#")[-1].replace("ConstraintComponent", ""),
            "severity": r["severity"].split("#")[-1], "focus": r["focusNode"], "nodeType": r["nodeType"],
            "path": r["resultPath"], "offendingValue": None if r["offendingValue"] is None else str(r["offendingValue"]),
            "message": meta.get("message") or r["resultMessage"], "n10sMessage": r["resultMessage"]})
    rules = json.loads((ROOT / "ontology" / "rules.json").read_text(encoding="utf-8"))
    rule_summary = []
    for rule in rules:
        hits = run(s, rule["cypher"])
        rule_summary.append({"id": rule["id"], "title": rule["title"], "findings": len(hits)})
        for h in hits:
            findings.append({"source": "Rule", "shape": rule["id"], "constraint": rule["title"],
                             "severity": rule["severity"], "focus": h["focus"], "nodeType": h["nodeType"],
                             "path": None, "offendingValue": None, "message": h["message"], "n10sMessage": None})
    for i, f in enumerate(sorted(findings, key=lambda f: (f["severity"], f["shape"], f["focus"] or ""))):
        f["id"] = f"V-{i + 1:03d}"
    missing = [f for f in findings if not f["focus"]]
    assert not missing, f"findings without focus node: {missing[:2]}"
    run(s, """UNWIND $rows AS f MATCH (n {uri: f.focus})
              CREATE (v:Violation {id: f.id, source: f.source, shape: f.shape, constraint: f.constraint,
                     severity: f.severity, nodeType: f.nodeType, message: f.message})-[:FOCUS_NODE]->(n)
              FOREACH (_ IN CASE WHEN f.path IS NULL THEN [] ELSE [1] END | SET v.path = f.path)
              FOREACH (_ IN CASE WHEN f.offendingValue IS NULL THEN [] ELSE [1] END | SET v.offendingValue = f.offendingValue)
              SET v.uri = 'http://example.org/plant/data/Violation/' + f.id""", rows=findings)
    print(f"  SHACL: {len(listed)} constraints, {len(rows)} results; rules: {rule_summary}")
    return findings, listed, rule_summary


def rdf_export(s):
    rows = run(s, """CALL n10s.rdf.export.cypher('MATCH (n:_Data)-[r]->(m:_Data) RETURN n, r, m')
                     YIELD subject, predicate, object, isLiteral, literalType, literalLang
                     RETURN subject, predicate, object, isLiteral, literalType, literalLang""")
    g = rdflib.Graph()
    g.bind("neo", "neo4j://graph.schema#")
    star = 0
    for r in rows:
        if r["subject"].startswith("<<"):  # RDF-star statement about a relationship property: not in plain Turtle
            star += 1
            continue
        subj = rdflib.URIRef(r["subject"])
        pred = rdflib.URIRef(r["predicate"])
        if r["isLiteral"]:
            obj = rdflib.Literal(r["object"], lang=r["literalLang"] or None,
                                 datatype=None if r["literalLang"] else (r["literalType"] or None))
        else:
            obj = rdflib.URIRef(r["object"])
        g.add((subj, pred, obj))
    EXPORT.mkdir(exist_ok=True)
    g.serialize(EXPORT / "plant-graph.ttl", format="turtle")
    print(f"  RDF export: {len(g)} triples (skipped {star} RDF-star triples for relationship properties)")
    return len(g)


def stats(s):
    labels = run(s, """MATCH (n) WHERE NOT any(l IN labels(n) WHERE l STARTS WITH '_n10s' OR l IN $internal)
                       UNWIND labels(n) AS l WITH l WHERE NOT l IN ['_Data'] RETURN l AS label, count(*) AS n
                       ORDER BY label""", internal=list(INTERNAL_LABELS))
    rels = run(s, "MATCH ()-[r]->() RETURN type(r) AS type, count(*) AS n ORDER BY type")
    return {r["label"]: r["n"] for r in labels}, {r["type"]: r["n"] for r in rels}


def finalize(s):
    run(s, "MATCH (n:_Data) REMOVE n:_Data, n._key")
    run(s, "DROP INDEX data_key IF EXISTS")


# ------------------------------------------------------------------------------------------------------
def push_to_aura(src, uri, user, password):
    print(f"Pushing to {uri.split('@')[-1]} ...")
    with src.session() as s:
        nodes = run(s, """MATCH (n) WHERE NOT any(l IN labels(n) WHERE l IN $internal)
                          RETURN elementId(n) AS k, labels(n) AS labels, properties(n) AS props""",
                    internal=list(INTERNAL_LABELS))
        rels = run(s, """MATCH (a)-[r]->(b) WHERE NOT any(l IN labels(a) + labels(b) WHERE l IN $internal)
                         RETURN elementId(a) AS a, elementId(b) AS b, type(r) AS t, properties(r) AS props""",
                   internal=list(INTERNAL_LABELS))
    dst = GraphDatabase.driver(uri, auth=(user, password))
    with dst.session() as d:
        run(d, "MATCH (n) CALL (n) { DETACH DELETE n } IN TRANSACTIONS OF 1000 ROWS")
        run(d, "CREATE INDEX push_key IF NOT EXISTS FOR (n:_Push) ON (n._k)")
        groups = {}
        for n in nodes:
            groups.setdefault(tuple(sorted(n["labels"])), []).append({"k": n["k"], "props": n["props"]})
        for labels, rows in groups.items():
            lab = ":".join(f"`{l}`" for l in labels)
            for i in range(0, len(rows), 500):
                run(d, f"UNWIND $rows AS r CREATE (n:{lab}:_Push) SET n = r.props, n._k = r.k", rows=rows[i:i + 500])
        by_type = {}
        for r in rels:
            by_type.setdefault(r["t"], []).append(r)
        for t, rows in by_type.items():
            for i in range(0, len(rows), 500):
                run(d, f"""UNWIND $rows AS r MATCH (a:_Push {{_k: r.a}}), (b:_Push {{_k: r.b}})
                           CREATE (a)-[x:`{t}`]->(b) SET x = r.props""", rows=rows[i:i + 500])
        run(d, "MATCH (n:_Push) REMOVE n:_Push, n._k")
        run(d, "DROP INDEX push_key IF EXISTS")
        run(d, "CREATE INDEX node_uri IF NOT EXISTS FOR (n:Resource) ON (n.uri)")
        for label in ("Equipment", "Batch", "PhaseRun", "Tag", "MaterialLot", "Material", "Phase"):
            run(d, f"CREATE INDEX idx_{label.lower()}_id IF NOT EXISTS FOR (n:{label}) ON (n.id)")
        cnt = run(d, "MATCH (n) RETURN count(n) AS n")[0]["n"], run(d, "MATCH ()-[r]->() RETURN count(r) AS n")[0]["n"]
    dst.close()
    assert cnt == (len(nodes), len(rels)), (cnt, len(nodes), len(rels))
    print(f"  Aura now holds {cnt[0]} nodes and {cnt[1]} relationships (identical to local).")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--push", action="store_true", help="copy the built graph to Aura (AURA_URI/AURA_USERNAME/AURA_PASSWORD)")
    args = ap.parse_args()
    t0 = time.time()
    drv = GraphDatabase.driver(LOCAL[0], auth=LOCAL[1:])
    with drv.session() as s:
        print("1. reset + n10s config")
        reset_and_configure(s)
        print("2. base graph + extensions")
        n_nodes, n_rels = load_base(s)
        ext = load_extensions(s)
        print("3-4. ontology import (n10s) + post-processing")
        onto = import_ontology(s, ext)
        print(f"  ontology: {onto['triplesLoaded']} triples loaded")
        print("5. n10s inference checks")
        inference = n10s_inference(s)
        print("6. SHACL validation (n10s) + rules")
        shapes, lookup = shapes_meta()
        findings, listed, rule_summary = validate(s, lookup)
        print("7. RDF export")
        n_triples = rdf_export(s)
        finalize(s)
        labels, rels = stats(s)
        version = run(s, "CALL dbms.components() YIELD versions RETURN versions[0] AS v")[0]["v"]
        try:
            n10s_version = run(s, "RETURN n10s.version() AS v")[0]["v"]
        except Exception:
            n10s_version = run(s, "SHOW PROCEDURES YIELD name, description WHERE name = 'n10s.rdf.import.inline' "
                                  "RETURN 'installed' AS v")[0]["v"]
    GEN.mkdir(parents=True, exist_ok=True)
    build = {
        "builtAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "neo4j": version, "n10s": n10s_version,
        "base": {"nodes": n_nodes, "relationships": n_rels},
        "labels": labels, "relationships": rels,
        "ontology": {"triplesLoaded": onto["triplesLoaded"]},
        "inference": inference,
        "shacl": {"constraints": len(listed), "findings": sum(1 for f in findings if f["source"] == "SHACL")},
        "rules": rule_summary,
        "findings": findings,
        "rdfExportTriples": n_triples,
    }
    (GEN / "build.json").write_text(json.dumps(build, indent=1, default=str), encoding="utf-8")
    (GEN / "shapes.json").write_text(json.dumps(shapes, indent=1), encoding="utf-8")
    pub = ROOT / "public" / "ontology"  # downloads on the Ontology page
    pub.mkdir(parents=True, exist_ok=True)
    for src in (ROOT / "ontology" / "plant.ttl", ROOT / "ontology" / "shapes.ttl", EXPORT / "plant-graph.ttl"):
        shutil.copyfile(src, pub / src.name)
    print(f"Done in {time.time() - t0:.1f}s: {sum(labels.values())} label entries, {sum(rels.values())} relationships, "
          f"{len(findings)} findings -> lib/generated/build.json")
    if args.push:
        env = {**env_file(), **os.environ}
        missing = [k for k in ("AURA_URI", "AURA_USERNAME", "AURA_PASSWORD") if not env.get(k)]
        if missing:
            sys.exit(f"--push needs {', '.join(missing)} in .env.local or the environment")
        if "localhost" in env["AURA_URI"] or "127.0.0.1" in env["AURA_URI"]:
            sys.exit("AURA_URI points to localhost: refusing to overwrite the build database")
        push_to_aura(drv, env["AURA_URI"], env["AURA_USERNAME"], env["AURA_PASSWORD"])
    drv.close()


if __name__ == "__main__":
    main()
