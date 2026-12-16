# Kirana POS v2 API: Laravel on PHP 8.6 + Apache.
# Built and started by ../docker-compose.yml. The same image also runs the scheduler (daily backups).

FROM php:8.6-apache-trixie AS base

# pdo_mysql for MySQL. pdo_sqlite (for importing the version 1 database) and OPcache are already
# part of the image. `composer check-platform-reqs` below fails the build if anything else is missing.
RUN set -eux; \
    docker-php-ext-install -j"$(nproc)" pdo_mysql; \
    php -m | grep -qi '^pdo_mysql$'; php -m | grep -qi '^pdo_sqlite$'; php -m | grep -qi '^Zend OPcache$'

RUN mv "$PHP_INI_DIR/php.ini-production" "$PHP_INI_DIR/php.ini"
COPY docker/php.ini "$PHP_INI_DIR/conf.d/zz-pos.ini"
COPY docker/apache.conf /etc/apache2/sites-available/000-default.conf
RUN a2enmod rewrite headers && a2disconf other-vhosts-access-log serve-cgi-bin

# ---- PHP packages (no dev tools) ----
FROM base AS vendor
COPY --from=composer:2 /usr/bin/composer /usr/bin/composer
RUN apt-get update && apt-get install -y --no-install-recommends unzip && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY composer.json composer.lock ./
RUN composer install --no-dev --no-scripts --no-autoloader --prefer-dist --no-interaction --no-progress \
    && composer check-platform-reqs --no-dev
COPY . .
RUN composer dump-autoload --no-dev --optimize --no-interaction \
    && rm -rf tests docker Dockerfile .dockerignore

# ---- final image ----
FROM base
WORKDIR /var/www/html
# the code stays owned by root; the web server user may write only to storage and bootstrap/cache
COPY --from=vendor /app /var/www/html
COPY docker/entrypoint.sh /usr/local/bin/pos-entrypoint
RUN chmod 755 /usr/local/bin/pos-entrypoint \
    && mkdir -p storage/app/private storage/app/backups storage/framework/cache/data storage/framework/sessions \
       storage/framework/views storage/logs bootstrap/cache /backups \
    && chown -R www-data:www-data storage bootstrap/cache /backups

ENV APP_ENV=production \
    APP_DEBUG=false \
    LOG_CHANNEL=stderr \
    LOG_LEVEL=warning \
    POS_BACKUP_DIR=/backups

EXPOSE 80
HEALTHCHECK --interval=10s --timeout=5s --start-period=60s --retries=5 \
    CMD curl -fsS -o /dev/null http://127.0.0.1/up || exit 1
ENTRYPOINT ["pos-entrypoint"]
CMD ["apache2-foreground"]
