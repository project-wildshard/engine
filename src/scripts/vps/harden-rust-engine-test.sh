#!/usr/bin/env bash
# RUST-ENGINE-TEST (Jake, 2026-12-24: "its a new subdomain and a new thing", ask A23): a demo of another engine beside the game,
# at https://rust-engine-test.wildshard.io. One static program on 127.0.0.1:8793 hands out its page, its files and a WebSocket. It has
# no part in the game: no database, no secret, no way out, a user of its own, and the last word on two cores production never uses.
# This step makes the site's key and takes its certificate; harden-caddy.sh writes the site once both are there.
#   harden-rust-engine-test.sh --print                    print the unit and stop (the engine's test reads it)
#   harden-rust-engine-test.sh --certificate <key> <ca>   judge the certificate on stdin as the root step does, print it, stop
# Run by harden-apply.sh as root, before harden-caddy.sh and never fatal to it. A rerun changes nothing and restarts nothing.
# No password is needed for the certificate: the key is made here and never leaves the box, the request is public, and a lane
# signed in to Cloudflare answers it with an Origin CA certificate and lays that in the agents' home. Root never opens that path.
set -euo pipefail
say() { printf '%-7s %-5s %s\n' "$1" "$2" "$3"; }
HOST=rust-engine-test.wildshard.io NAME=wildshard-rust-engine-test AGENT=wildshard-agent
HOME_DIR=/var/lib/rust-engine-test UNIT=/etc/systemd/system/$NAME.service
ORIGIN=/etc/caddy/origin CERT=/etc/caddy/origin/rust-engine-test.pem KEY=/etc/caddy/origin/rust-engine-test.key
REQUEST=/etc/caddy/rust-engine-test.csr OFFERED=/home/wildshard-agent/rust-engine-test.pem
# Cloudflare's Origin CA root for ECC certificates (https://developers.cloudflare.com/ssl/static/origin_ca_ecc_root.pem, read
# 2026-12-24, valid to 2029-08-15). The one signer this site's certificate may have.
ORIGIN_CA='-----BEGIN CERTIFICATE-----
MIICiTCCAi6gAwIBAgIUXZP3MWb8MKwBE1Qbawsp1sfA/Y4wCgYIKoZIzj0EAwIw
gY8xCzAJBgNVBAYTAlVTMRMwEQYDVQQIEwpDYWxpZm9ybmlhMRYwFAYDVQQHEw1T
YW4gRnJhbmNpc2NvMRkwFwYDVQQKExBDbG91ZEZsYXJlLCBJbmMuMTgwNgYDVQQL
Ey9DbG91ZEZsYXJlIE9yaWdpbiBTU0wgRUNDIENlcnRpZmljYXRlIEF1dGhvcml0
eTAeFw0xOTA4MjMyMTA4MDBaFw0yOTA4MTUxNzAwMDBaMIGPMQswCQYDVQQGEwJV
UzETMBEGA1UECBMKQ2FsaWZvcm5pYTEWMBQGA1UEBxMNU2FuIEZyYW5jaXNjbzEZ
MBcGA1UEChMQQ2xvdWRGbGFyZSwgSW5jLjE4MDYGA1UECxMvQ2xvdWRGbGFyZSBP
cmlnaW4gU1NMIEVDQyBDZXJ0aWZpY2F0ZSBBdXRob3JpdHkwWTATBgcqhkjOPQIB
BggqhkjOPQMBBwNCAASR+sGALuaGshnUbcxKry+0LEXZ4NY6JUAtSeA6g87K3jaA
xpIg9G50PokpfWkhbarLfpcZu0UAoYy2su0EhN7wo2YwZDAOBgNVHQ8BAf8EBAMC
AQYwEgYDVR0TAQH/BAgwBgEB/wIBAjAdBgNVHQ4EFgQUhTBdOypw1O3VkmcH/es5
tBoOOKcwHwYDVR0jBBgwFoAUhTBdOypw1O3VkmcH/es5tBoOOKcwCgYIKoZIzj0E
AwIDSQAwRgIhAKilfntP2ILGZjwajktkBtXE1pB4Y/fjAfLkIRUzrI15AiEA5UCL
XYZZ9m2c3fKwIenMMojL1eqydsgqj/wK4p5kagQ=
-----END CERTIFICATE-----'

unit() {
  cat <<EOF
# RUST-ENGINE-TEST: written by harden-rust-engine-test.sh; a hand edit is undone by the next harden.
[Unit]
Description=Wildshard rust-engine-test (a demo of another engine, loopback only)
After=network.target

[Service]
DynamicUser=yes
# The agents put releases into $HOME_DIR/releases and point $HOME_DIR/current at one. Only this unit's own user opens what is there:
# env and test are root's programs, so systemd itself never opens a path that the agents' account can swap.
# Without a release the start is skipped, and that is no failure.
ExecCondition=/usr/bin/test -x $HOME_DIR/current/server
ExecStart=/usr/bin/env $HOME_DIR/current/server --dir $HOME_DIR/current/page --data $HOME_DIR/current/data --port 8793 --behind yes --pages https://$HOST --per-address 32
WorkingDirectory=/
Restart=always
RestartSec=5
# The live game goes first. Production has cores 0-8 for itself; 11-12 are staging's and the cook's too, and they win there.
AllowedCPUs=11-12
CPUQuota=100%
CPUWeight=10
IOWeight=10
Nice=10
MemoryMax=1G
MemorySwapMax=0
OOMScoreAdjust=500
# Each open request has a thread of its own, 1,024 at most.
TasksMax=1200
LimitNOFILE=8192
# It reads its own files, answers on its one port, and may do nothing else.
NoNewPrivileges=yes
CapabilityBoundingSet=
AmbientCapabilities=
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
PrivateUsers=yes
PrivateIPC=yes
DevicePolicy=closed
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectKernelLogs=yes
ProtectControlGroups=yes
ProtectClock=yes
ProtectHostname=yes
ProtectProc=invisible
ProcSubset=pid
RestrictSUIDSGID=yes
RestrictRealtime=yes
RestrictNamespaces=yes
RestrictAddressFamilies=AF_INET
LockPersonality=yes
MemoryDenyWriteExecute=yes
SystemCallArchitectures=native
SystemCallFilter=@system-service
SystemCallFilter=~@privileged @resources
SystemCallErrorNumber=EPERM
KeyringMode=private
RemoveIPC=yes
UMask=0077
# No port but its own, so it can never take a game server's while that one restarts.
SocketBindDeny=any
SocketBindAllow=ipv4:tcp:8793
IPAddressDeny=any
IPAddressAllow=localhost

[Install]
WantedBy=multi-user.target
EOF
}

# The certificate on stdin, written anew as one PEM block and nothing else, if it is for this key, names this host alone and was
# signed by this CA. Otherwise the reason, on stderr. The CA is the only one asked: the box's own trust store is kept out.
certificate() {
  local key=$1 ca=$2 pem names
  if ! pem=$(head -c 16384 | openssl x509 2>/dev/null) || [ -z "$pem" ]; then echo 'it is no certificate' >&2; return 1; fi
  if [ "$(openssl x509 -noout -pubkey <<<"$pem")" != "$(openssl pkey -in "$key" -pubout)" ]; then echo 'it is for another key' >&2; return 1; fi
  names=$(openssl x509 -noout -text <<<"$pem" | awk '/X509v3 Subject Alternative Name/ {getline; gsub(/ /, ""); print}')
  if [ "$names" != "DNS:$HOST" ]; then echo "it names '$names', not $HOST alone" >&2; return 1; fi
  if ! SSL_CERT_DIR=/nonexistent SSL_CERT_FILE=/nonexistent openssl verify -purpose sslserver -CAfile "$ca" <<<"$pem" >/dev/null 2>&1; then
    echo 'it is not signed by the pinned Origin CA, or not valid today' >&2; return 1
  fi
  printf '%s\n' "$pem"
}

case "${1:-}" in
  --print) unit; exit 0 ;;
  --certificate)
    if [ $# != 3 ]; then say stop RET 'usage: harden-rust-engine-test.sh --certificate <key> <ca>'; exit 1; fi
    certificate "$2" "$3"; exit 0 ;;
  '') ;;
  *) say stop RET 'usage: harden-rust-engine-test.sh [--print | --certificate <key> <ca>]'; exit 1 ;;
esac
if [ "$(id -u)" != 0 ]; then say stop RET 'Run with sudo (harden.sh runs it)'; exit 1; fi

# --- The key and the request for its certificate. Each is written beside its place and moved there whole.
install -d -m 750 -o root -g caddy "$ORIGIN"
if [ -s "$KEY" ]; then chown root:caddy "$KEY"; chmod 640 "$KEY"; say ok RET "$KEY"
else
  temporary=$(umask 077; mktemp "$ORIGIN/.key.XXXXXX")
  openssl genpkey -quiet -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out "$temporary"
  chown root:caddy "$temporary"; chmod 640 "$temporary"; mv -f -- "$temporary" "$KEY"; say doing RET "make $KEY; it never leaves this box"
fi
if [ -s "$REQUEST" ] && [ "$(openssl req -in "$REQUEST" -noout -pubkey 2>/dev/null)" = "$(openssl pkey -in "$KEY" -pubout)" ]; then say ok RET "$REQUEST"
else
  temporary=$(mktemp /etc/caddy/.csr.XXXXXX)
  openssl req -new -key "$KEY" -subj "/CN=$HOST" -addext "subjectAltName=DNS:$HOST" -out "$temporary"
  chown root:root "$temporary"; chmod 644 "$temporary"; mv -f -- "$temporary" "$REQUEST"; say doing RET "write $REQUEST"
fi

# --- The certificate. The agents' own user reads its file, at most 16 KiB in 10 seconds; root sees only the bytes.
offered=$(timeout 10 runuser -u "$AGENT" -- head -c 16384 "$OFFERED" 2>/dev/null | tr -d '\0') || offered=
if [ -z "$offered" ]; then
  if [ -s "$CERT" ]; then say ok RET "$CERT"
  else say wait RET "have Cloudflare's Origin CA sign $REQUEST for $HOST alone (ECC), lay it at $OFFERED, then rerun harden.sh; the site stays off"; fi
elif ! accepted=$(certificate "$KEY" <(printf '%s\n' "$ORIGIN_CA") <<<"$offered" 2>&1); then say warn RET "$OFFERED is not taken: $accepted"
elif [ "$(cat "$CERT" 2>/dev/null)" = "$accepted" ]; then say ok RET "$CERT"
else
  temporary=$(umask 077; mktemp "$ORIGIN/.pem.XXXXXX")
  printf '%s\n' "$accepted" > "$temporary"
  chown root:caddy "$temporary"; chmod 640 "$temporary"; mv -f -- "$temporary" "$CERT"; say doing RET "take the certificate from $OFFERED to $CERT"
fi

# --- The service. Its folder is the agents' own, so a release goes up without root; root opens nothing in it.
install -d -m 755 -o "$AGENT" -g "$AGENT" "$HOME_DIR"
text=$(unit)
# A unit pinned to cores the box doesn't have never starts (rebuild.sh).
if [ "$(nproc)" -lt 13 ]; then text=$(printf '%s\n' "$text" | sed 's/^AllowedCPUs=/# AllowedCPUs needs 16 cores: /'); fi
if [ "$(cat "$UNIT" 2>/dev/null)" = "$text" ]; then say ok RET "$UNIT"
else
  temporary=$(mktemp /etc/systemd/system/.rust-engine-test.XXXXXX)
  printf '%s\n' "$text" > "$temporary"; chmod 644 "$temporary"; mv -f -- "$temporary" "$UNIT"; systemctl daemon-reload; say doing RET "write $UNIT"
  systemctl try-restart "$NAME.service"
fi
systemctl enable --quiet "$NAME.service"
if systemctl is-active --quiet "$NAME.service"; then say ok RET "$NAME runs"
else
  systemctl start "$NAME.service"
  if systemctl is-active --quiet "$NAME.service"; then say doing RET "start $NAME"
  else say wait RET "no release at $HOME_DIR/current yet: lay one there, then 'sudo systemctl start $NAME'"; fi
fi
