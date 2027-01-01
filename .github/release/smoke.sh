#!/usr/bin/env bash
set -euo pipefail
component=$1
image=$2
[[ $(docker image inspect -f '{{.Os}}/{{.Architecture}}' "$image") == linux/arm64 ]]
trap 'docker rm -f "$container" >/dev/null' EXIT
case "$component" in
  frontend)
    container=$(docker run -d -p 127.0.0.1::8080 "$image")
    port=$(docker port "$container" 8080/tcp)
    curl --retry 5 --retry-connrefused -fsS "http://$port/" | grep 'id="root"'
    ;;
  backend)
    # Exercise module loading and startup, without ever giving the processes a database.
    for entry in server worker bot; do
      container=$(docker run -d --network none "$image" node "dist/$entry.js")
      for _ in {1..15}; do
        if docker logs "$container" 2>&1 | grep -q 'Waiting for PostgreSQL'; then break; fi
        sleep 1
      done
      docker logs "$container" 2>&1 | grep 'Waiting for PostgreSQL'
      docker rm -f "$container" >/dev/null
    done
    trap - EXIT
    ;;
  *) exit 1 ;;
esac
