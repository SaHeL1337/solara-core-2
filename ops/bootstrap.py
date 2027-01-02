"""Fixed host code. Never replaced by an automatic release."""
import os
from pathlib import Path
import re
import shutil
import sys
import tempfile

from release import BUNDLE
from verify_release import command, require

ROOT = Path("/opt/solara-deploy")
SCHEMA = "backend/prisma/schema.prisma"
IDENT = r"[A-Za-z][A-Za-z0-9_]{0,62}"
TYPES = {"String": "text", "Int": "integer", "Boolean": "boolean", "BigInt": "bigint",
         "Float": "double precision", "Json": "jsonb", "DateTime": "timestamp(3) without time zone"}


def lines(schema):
    # Compare complete statements, including every annotation. Never interpret SQL.
    require(not re.search(r"/\*|\*/|@@(?:map|schema)\b", schema), "manual schema review required")
    for line in schema.splitlines():
        # Leave lines with quoted strings intact (they may include //).
        code = line.strip()
        if code and not code.startswith("//"):
            yield code


def additions(before, after):
    """Only insert optional scalar fields into existing, unmapped models."""
    if before == after:
        return []
    old = iter(lines(before))
    expected = next(old, None)
    model = None
    changes = []
    for line in lines(after):
        if line == expected:
            expected = next(old, None)
            start = re.fullmatch(rf"model\s+({IDENT})\s*\{{", line)
            if start:
                model = start[1]
            elif line == "}":
                model = None
            continue
        field = re.fullmatch(rf"({IDENT})\s+(\w+)\?", line)
        require(model and field and field[2] in TYPES, "manual schema review required")
        changes.append((model, field[1], TYPES[field[2]]))
    require(expected is None, "manual schema review required")
    return changes


def migrate(compose, changes):
    # Identifiers come only from the strict grammar above. All types are local constants.
    # An interrupted rollout can encounter an already committed column on retry.
    statements = ["BEGIN", "SET LOCAL lock_timeout = '3s'", "SET LOCAL statement_timeout = '30s'"]
    for table, field, kind in changes:
        require(re.fullmatch(IDENT, table) and re.fullmatch(IDENT, field) and kind in TYPES.values(),
                "invalid column")
        statements.append(f'ALTER TABLE ONLY public."{table}" ADD COLUMN IF NOT EXISTS "{field}" {kind}')
        statements.append(f"""DO $check$
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_attribute
            WHERE attrelid = 'public."{table}"'::regclass AND attname = '{field}'
            AND pg_catalog.format_type(atttypid, atttypmod) = '{kind}'
            AND NOT attnotnull AND NOT atthasdef AND NOT attisdropped
            AND attidentity = '' AND attgenerated = '') THEN
            RAISE EXCEPTION 'incompatible existing column';
          END IF;
        END $check$""")
    compose("exec", "-T", "db", "sh", "-ec",
            'exec psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "$1"',
            "migration", ";\n".join([*statements, "COMMIT"]))


def plan(files):
    require(set(files) == set(BUNDLE), "unexpected release files")
    current = ROOT / "current"
    existing = {path: (current / Path(path).name).read_text() for path in BUNDLE}
    if existing == files:
        return None
    return additions(existing[SCHEMA], files[SCHEMA])


def sync(path):
    fd = os.open(path, os.O_RDONLY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def stage(files):
    require(set(files) == set(BUNDLE), "unexpected release files")
    keep = {(ROOT / name).resolve() for name in ("current", "previous")}
    for path in ROOT.glob("build-*"):
        if path not in keep and not path.is_symlink() and (path / ".controller").is_file():
            shutil.rmtree(path)
    directory = Path(tempfile.mkdtemp(dir=ROOT, prefix="build-"))
    (directory / ".controller").touch()
    for name in BUNDLE:
        path = directory / Path(name).name
        with path.open("x") as stream:
            stream.write(files[name])
            stream.flush()
            os.fchmod(stream.fileno(), 0o700 if name == "ops/monitor.py" else 0o600)
            os.fsync(stream.fileno())
    # The bootstrap and verification modules always resolve to the host copies.
    for name in ("bootstrap.py", "verify_release.py", "release.py"):
        (directory / name).symlink_to(ROOT / name)
    sync(directory)
    sync(ROOT)
    command(sys.executable, "-I", "-B", "-c", """
import sys
sys.path.insert(0, sys.argv[1])
import deploy, release_status, monitor, patch_notes
for fn in (deploy.main, deploy.recover, deploy.poll, deploy.rollout, monitor.main,
           monitor.web, release_status.snapshot, release_status.enrich, patch_notes.bind,
           patch_notes.confirmed, patch_notes.stage, patch_notes.clear, patch_notes.announcement):
    if not callable(fn):
        sys.exit(1)
""", str(directory), timeout=15)
    return directory.name


def point(name, destination):
    link = ROOT / (name + ".new")
    link.unlink(missing_ok=True)
    link.symlink_to(destination)
    link.replace(ROOT / name)
    sync(ROOT)


def activate(build):
    # Idempotent if power failed after the pointer switch but before marker removal.
    require(re.fullmatch(r"build-[a-z0-9_]+", build) and (ROOT / build).is_dir(),
            "missing staged controller")
    current = ROOT / "current"
    if current.is_symlink():
        previous = os.readlink(current)
        if previous == build:
            return
        point("previous", previous)
    point("current", build)


def seed(files, schema):
    """One-time setup while stopped. Preserve the schema actually applied to the DB."""
    build = stage({**files, SCHEMA: schema})
    activate(build)
    for path in BUNDLE:
        if path != SCHEMA:
            name = Path(path).name
            point(name, "current/" + name)


if __name__ == "__main__":
    from release import COMMIT, bundle, source

    if len(sys.argv) != 3 or not all(re.fullmatch(COMMIT, sha) for sha in sys.argv[1:]):
        sys.exit("Usage: bootstrap.py REVIEWED_COMMIT APPLIED_SCHEMA_COMMIT")
    os.umask(0o077)
    seed(bundle(sys.argv[1]), source(sys.argv[2], SCHEMA))
