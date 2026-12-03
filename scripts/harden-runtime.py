"""Preview/apply the non-root runtime change to the existing build files.

Preserves build registry settings and secret mounts. Run from the app checkout.
No containers, permissions or volumes are modified by this script.
"""
import argparse
import difflib
from pathlib import Path
import re


def replace_once(text, old, new):
    if text.count(old) != 1:
        raise ValueError(f'Expected exactly one occurrence of: {old!r}')
    return text.replace(old, new, 1)


def harden(docker, entry, supervisor):
    # Require the original pattern before changing the actual checkout.
    docker = replace_once(docker, 'RUN chmod +x /app/entrypoint.sh\n', '')
    docker = replace_once(docker, 'RUN groupadd --gid 1001 faraday', 'RUN chmod +x /app/entrypoint.sh && mkdir -p /data /var/log && ' + chr(92) + '\n    groupadd --gid 1001 faraday')
    for pattern in (
        r'(?m)^RUN[ \t]+mkdir[ \t]+-p[ \t]+/data[ \t]+/var/log[ \t]*\n',
        r'(?m)^VOLUME[ \t]+\[[ \t]*"/data"[ \t]*\][ \t]*\n',
    ):
        docker, count = re.subn(pattern, '', docker)
        if count != 1:
            raise ValueError(
                f'Expected exactly one Dockerfile instruction: {pattern}; found {count}'
            )
    docker = replace_once(docker, '--no-create-home faraday', '--create-home faraday')
    docker = replace_once(docker, 'chown -R faraday:faraday /app /var/log', 'chown -R faraday:faraday /app /var/log /data')
    docker = replace_once(docker, 'USER root', 'ENV HOME=/home/faraday\nVOLUME ["/data"]\nUSER faraday')
    old_health = 'CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen(\'http://localhost:3000/api/health\', timeout=5).status == 200 else 1)" || exit 1'
    new_health = 'CMD ["python", "-c", "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen(\'http://localhost:3000/api/health\', timeout=5).status == 200 else 1)"]'
    docker = replace_once(docker, old_health, new_health)
    docker = re.sub(r'(?m)^# supervisord needs to write pid files as root.*\n# Keep root for supervisord.*\n', '# Runtime processes run as faraday (UID 1001).\n', docker)
    entry = replace_once(entry, 'mkdir -p /data\n', '''mkdir -p /data
if [ "$(id -u)" -eq 0 ]; then
  echo "Refusing root runtime; run as faraday (UID 1001)." >&2
  exit 1
fi
if [ ! -w /data ]; then
  echo "Persistent /data must be writable by the runtime UID." >&2
  exit 1
fi
''')
    entry = replace_once(entry, 'SECRET_KEY="$(head -c 48 /dev/urandom | base64 | tr -dc \'a-zA-Z0-9\' | head -c 48)"', 'SECRET_KEY="$(python -c \'import secrets; print(secrets.token_hex(32))\')"')
    entry = replace_once(entry, '# The app processes run as the non-root \'faraday\' user; hand them /data.\nchown -R faraday:faraday /data 2>/dev/null || true\n', '# Volume ownership must be prepared before deployment.\n')
    if supervisor.count('user=faraday\n') != 2:
        raise ValueError('Unexpected supervisord program-user configuration')
    supervisor = supervisor.replace('user=faraday\n', '')
    supervisor = replace_once(supervisor, 'nodaemon=true\n', 'nodaemon=true\npidfile=/tmp/supervisord.pid\n')
    return docker, entry, supervisor


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--apply', action='store_true', help='Write the three reviewed files')
    cli.add_argument('--frontend-image', help='Approved full digest reference for frontend builder')
    cli.add_argument('--node-image', help='Approved full digest reference for Node runtime')
    cli.add_argument('--python-image', help='Approved full digest reference for Python runtime')
    args = cli.parse_args()
    paths = [Path(n) for n in ('Dockerfile', 'entrypoint.sh', 'supervisord.conf')]
    originals = [p.read_text() for p in paths]
    try:
        updated = harden(*originals)
        refs = (args.frontend_image, args.node_image, args.python_image)
        if any(refs):
            if not all(refs) or not all(re.fullmatch(r'[A-Za-z0-9._:/-]+@sha256:[0-9a-f]{64}', ref) for ref in refs):
                raise ValueError('Supply all three verified image references including @sha256 digest')
            docker, entry, supervisor = updated
            for old, ref in zip(('FROM node:22-alpine AS frontend-builder', 'FROM node:22-trixie-slim AS node-runtime', 'FROM python:3.12-slim'), refs):
                suffix = old.split(' AS ', 1)
                docker = replace_once(docker, old, 'FROM ' + ref + (' AS ' + suffix[1] if len(suffix) == 2 else ''))
            updated = docker, entry, supervisor
    except ValueError as error:
        cli.error(str(error))
    for path, old, new in zip(paths, originals, updated):
        print(''.join(difflib.unified_diff(old.splitlines(keepends=True), new.splitlines(keepends=True), fromfile=str(path), tofile=str(path))), end='')
    if args.apply:
        for path, new in zip(paths, updated):
            path.write_text(new)
        print('Runtime patch applied. Verify volume access before deployment.')
    else:
        print('Preview only. Use --apply after reviewing the diff.')


if __name__ == '__main__':
    main()
