#!/bin/sh
# Hosted volumes (Fly, Railway, bind mounts) are often mounted owned by root.
# When started as root, give the data dir to the node user, then run meetdo as node.
set -e
if [ "$(id -u)" = "0" ]; then
  mkdir -p "$DATA_DIR"
  chown -R node:node "$DATA_DIR" || echo "warning: could not change owner of $DATA_DIR" >&2
  exec setpriv --reuid=node --regid=node --init-groups "$@"
fi
exec "$@"
