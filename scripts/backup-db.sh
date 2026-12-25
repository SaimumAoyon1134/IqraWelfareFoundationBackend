#!/usr/bin/env bash
# Makes a compressed copy of the whole database.   MONGODB_URI="..." scripts/backup-db.sh
# Needs the MongoDB Database Tools (mongodump): https://www.mongodb.com/docs/database-tools/installation/
# Optional: BACKUP_DIR (default ./backups) and BACKUP_GPG_RECIPIENT (encrypts the copy with that GPG key).
set -euo pipefail

: "${MONGODB_URI:?Set MONGODB_URI to the production connection string (and never paste it somewhere shared)}"
command -v mongodump >/dev/null || { echo "mongodump is not installed. See the link at the top of this file." >&2; exit 1; }

umask 077 # only you can read the files this creates
DIR="${BACKUP_DIR:-backups}"
mkdir -p "$DIR"
FILE="$DIR/iqra-$(date -u +%Y%m%dT%H%M%SZ).archive.gz"

mongodump --uri="$MONGODB_URI" --gzip --archive="$FILE"

if [ -n "${BACKUP_GPG_RECIPIENT:-}" ]; then
  gpg --yes --encrypt --recipient "$BACKUP_GPG_RECIPIENT" --output "$FILE.gpg" "$FILE"
  rm -f "$FILE" # only reached if encryption succeeded (set -e stops the script otherwise)
  FILE="$FILE.gpg"
fi

echo "Backup written: $FILE ($(du -h "$FILE" | cut -f1))"
echo "It holds donor names, emails and phone numbers. Keep it encrypted, off this computer too, and never email it or put it in a shared folder."
