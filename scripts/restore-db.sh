#!/usr/bin/env bash
# Restores a backup made by backup-db.sh into a database you name. Use it for a restore TEST, or for a real recovery.
#   scripts/restore-db.sh <backup.archive.gz> <target-connection-string> <database-name-in-the-backup> [new-database-name]
# Give a NEW database name to restore beside the live one and check it first (recommended). The same name overwrites.
set -euo pipefail

if [ "$#" -lt 3 ]; then sed -n '2,4p' "$0" | sed 's/^# \{0,1\}//'; exit 1; fi
FILE="$1"; TARGET_URI="$2"; SOURCE_DB="$3"; TARGET_DB="${4:-$3}"
[ -f "$FILE" ] || { echo "No such file: $FILE" >&2; exit 1; }
case "$FILE" in *.gpg) echo "Decrypt it first:  gpg --output backup.archive.gz --decrypt $FILE" >&2; exit 1 ;; esac
command -v mongorestore >/dev/null || { echo "mongorestore is not installed (MongoDB Database Tools)." >&2; exit 1; }

if [ "$SOURCE_DB" = "$TARGET_DB" ]; then
  echo "This will OVERWRITE the database '$TARGET_DB' on the target with the backup."
  read -r -p "Type RESTORE to continue: " answer
  [ "$answer" = "RESTORE" ] || { echo "Cancelled."; exit 1; }
  DROP="--drop"
else
  DROP=""
fi

# shellcheck disable=SC2086
mongorestore --uri="$TARGET_URI" --gzip --archive="$FILE" --nsInclude="${SOURCE_DB}.*" --nsFrom="${SOURCE_DB}.*" --nsTo="${TARGET_DB}.*" $DROP
echo "Restored '$SOURCE_DB' from $FILE into '$TARGET_DB'."
