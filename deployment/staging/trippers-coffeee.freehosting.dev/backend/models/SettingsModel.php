<?php
declare(strict_types=1);

/**
 * Read/write access to the system_settings table.
 */

final class SettingsModel
{
    public static function store(PDO $pdo): array
    {
        return (array)setting('store', ['storeName'=>'Trippers Coffee','supportEmail'=>'hello@tripperscoffee.com','phone'=>'','address'=>'','deliveryFee'=>60,'taxRate'=>0.08,'maintenanceMode'=>false]);
    }
}
