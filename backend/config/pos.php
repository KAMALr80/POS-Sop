<?php

return [
    // Folder for SQL backups (newest 60 are kept). Default: storage/app/backups
    'backup_dir' => env('POS_BACKUP_DIR') ?: null,
];
