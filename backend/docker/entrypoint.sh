#!/bin/sh
# Prepares the API container, then starts what was asked for:
#   apache2-foreground   the API (default): creates or upgrades the tables, shows the setup code
#   scheduler            twice-daily backups (php artisan schedule:work)
#   anything else        runs as the web server user, e.g. `php artisan pos:backup`
set -eu
cd /var/www/html

as_www() { setpriv --reuid=www-data --regid=www-data --init-groups -- "$@"; }

backups="${POS_BACKUP_DIR:-/backups}"
mkdir -p storage/app/private storage/framework/cache/data storage/framework/sessions storage/framework/views \
    storage/logs bootstrap/cache "$backups"
chown -R www-data:www-data storage bootstrap/cache
# a Windows folder shared into the container may not allow chown; it is writable anyway
chown www-data:www-data "$backups" 2>/dev/null || true

# The encryption key is made once and kept in the storage volume, unless APP_KEY is given.
if [ -z "${APP_KEY:-}" ]; then
    keyfile=storage/app/private/app-key
    if [ ! -s "$keyfile" ]; then
        php -r 'echo "base64:", base64_encode(random_bytes(32));' > "$keyfile.tmp"
        mv "$keyfile.tmp" "$keyfile"
    fi
    chown www-data:www-data "$keyfile"
    chmod 600 "$keyfile"
    APP_KEY="$(cat "$keyfile")"
    export APP_KEY
fi

# settings are read once per start (restart the container after changing docker-compose.yml)
as_www php artisan optimize --quiet

case "$1" in
    apache2-foreground)
        as_www php artisan migrate --force
        echo "------------------------------------------------------------"
        as_www php artisan pos:setup-code --no-ansi || true
        echo "------------------------------------------------------------"
        exec "$@"
        ;;
    scheduler)
        exec setpriv --reuid=www-data --regid=www-data --init-groups -- php artisan schedule:work
        ;;
    *)
        exec setpriv --reuid=www-data --regid=www-data --init-groups -- "$@"
        ;;
esac
