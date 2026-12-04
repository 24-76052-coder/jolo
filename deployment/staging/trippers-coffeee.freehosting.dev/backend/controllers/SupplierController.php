<?php
declare(strict_types=1);

/**
 * Supplier CRUD.
 */

final class SupplierController
{
    public static function list(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
                require_user(['admin']);
                $rows=$pdo->query('SELECT id,name,contact_person,phone,email,address,status,created_at FROM suppliers ORDER BY name,id')->fetchAll();
                respond(['suppliers'=>array_map(static fn(array $r): array => [
                    'id'=>(string)$r['id'],'name'=>$r['name'],'contactPerson'=>$r['contact_person'] ?? '',
                    'phone'=>$r['phone'] ?? '','email'=>$r['email'] ?? '','address'=>$r['address'] ?? '',
                    'status'=>ucfirst($r['status']),'createdAt'=>$r['created_at'],
                ],$rows)]);
    }

    public static function create(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
                require_write(); $user=require_user(['admin']);
                $name=trim((string)($input['name'] ?? ''));
                if (mb_strlen($name)<2 || mb_strlen($name)>150) fail(422,'Enter a supplier name between 2 and 150 characters.');
                $email=strtolower(trim((string)($input['email'] ?? '')));
                if ($email!=='' && !valid_email($email)) fail(422,'Enter a valid supplier email.');
                try {
                    $pdo->prepare('INSERT INTO suppliers(name,contact_person,phone,email,address,status,created_by) VALUES(?,?,?,?,?,?,?)')
                        ->execute([$name,mb_substr(trim((string)($input['contactPerson'] ?? '')),0,120) ?: null,mb_substr(trim((string)($input['phone'] ?? '')),0,40) ?: null,$email ?: null,mb_substr(trim((string)($input['address'] ?? '')),0,500) ?: null,empty($input['active'])?'inactive':'active',$user['id']]);
                } catch (PDOException $e) { if ((string)$e->getCode()==='23000') fail(409,'A supplier with that email already exists.'); throw $e; }
                $id=(int)$pdo->lastInsertId(); audit($user,'supplier.create',$name,'Supplier created'); respond(['id'=>(string)$id],201);
    }

    public static function update(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
                require_write(); $user=require_user(['admin']); $id=(int)$match[1];
                $check=$pdo->prepare('SELECT id FROM suppliers WHERE id=?'); $check->execute([$id]);
                if (!$check->fetchColumn()) fail(404,'Supplier not found.');
                $name=trim((string)($input['name'] ?? ''));
                if (mb_strlen($name)<2 || mb_strlen($name)>150) fail(422,'Enter a valid supplier name.');
                $email=strtolower(trim((string)($input['email'] ?? '')));
                if ($email!=='' && !valid_email($email)) fail(422,'Enter a valid supplier email.');
                $status=array_key_exists('status',$input)?(strtolower((string)$input['status'])==='active'?'active':'inactive'):'active';
                try {
                    $pdo->prepare('UPDATE suppliers SET name=?,contact_person=?,phone=?,email=?,address=?,status=? WHERE id=?')
                        ->execute([$name,mb_substr(trim((string)($input['contactPerson'] ?? '')),0,120) ?: null,mb_substr(trim((string)($input['phone'] ?? '')),0,40) ?: null,$email ?: null,mb_substr(trim((string)($input['address'] ?? '')),0,500) ?: null,$status,$id]);
                } catch (PDOException $e) { if ((string)$e->getCode()==='23000') fail(409,'A supplier with that email already exists.'); throw $e; }
                audit($user,'supplier.update',(string)$id,'Supplier updated'); respond(['ok'=>true]);
    }

    public static function deactivate(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
                require_write(); $user=require_user(['admin']); $id=(int)$match[1];
                $stmt=$pdo->prepare("UPDATE suppliers SET status='inactive' WHERE id=?"); $stmt->execute([$id]);
                if (!$stmt->rowCount()) fail(404,'Supplier not found.');
                audit($user,'supplier.deactivate',(string)$id,'Supplier deactivated'); respond(['ok'=>true]);
    }
}
