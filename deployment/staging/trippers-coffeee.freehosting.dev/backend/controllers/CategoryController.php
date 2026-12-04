<?php
declare(strict_types=1);

/**
 * Category CRUD and safe product reassignment.
 */

final class CategoryController
{
    public static function list(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
                require_user(['admin']);
                $rows = $pdo->query("SELECT c.id,c.name,c.slug,c.description,c.is_active,c.sort_order,(SELECT COUNT(*) FROM products p WHERE p.category_id=c.id) products FROM categories c ORDER BY c.sort_order,c.id")->fetchAll();
                respond(['categories' => array_map(static fn(array $r): array => [
                    'id'=>(string)$r['id'],'name'=>$r['name'],'slug'=>$r['slug'],'description'=>$r['description'] ?? '',
                    'active'=>(bool)$r['is_active'],'sortOrder'=>(int)$r['sort_order'],'productCount'=>(int)$r['products'],
                ], $rows)]);
    }

    public static function create(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
                require_write(); $user = require_user(['admin']);
                $name = trim((string)($input['name'] ?? ''));
                if (mb_strlen($name) < 2 || mb_strlen($name) > 120) fail(422, 'Enter a category name between 2 and 120 characters.');
                $slug = strtolower(trim((string)preg_replace('/[^a-z0-9]+/i', '-', $name), '-'));
                if ($slug === '') fail(422, 'Enter a category name with letters or numbers.');
                if (($input['slug'] ?? '') !== '') $slug = strtolower(trim((string)preg_replace('/[^a-z0-9-]+/','-',(string)$input['slug']),'-'));
                try {
                    $pdo->prepare('INSERT INTO categories(name,slug,description,is_active,sort_order) VALUES(?,?,?,?,?)')
                        ->execute([$name,$slug,mb_substr(trim((string)($input['description'] ?? '')),0,500) ?: null,empty($input['active'])?0:1,(int)($input['sortOrder'] ?? 0)]);
                } catch (PDOException $e) { if ((string)$e->getCode()==='23000') fail(409,'That category name or slug already exists.'); throw $e; }
                $id = (int)$pdo->lastInsertId(); audit($user,'category.create',$name,'Category created'); bump_version();
                respond(['category'=>['id'=>(string)$id,'name'=>$name,'slug'=>$slug]],201);
    }

    public static function update(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
                require_write(); $user = require_user(['admin']); $id=(int)$match[1];
                $check=$pdo->prepare('SELECT id,name FROM categories WHERE id=?'); $check->execute([$id]); $old=$check->fetch();
                if (!$old) fail(404,'Category not found.');
                $name=trim((string)($input['name'] ?? $old['name']));
                if (mb_strlen($name)<2 || mb_strlen($name)>120) fail(422,'Enter a valid category name.');
                $slug=($input['slug'] ?? '')!=='' ? strtolower(trim((string)preg_replace('/[^a-z0-9-]+/','-',(string)$input['slug']),'-')) : strtolower(trim((string)preg_replace('/[^a-z0-9]+/i','-',$name),'-'));
                if ($slug==='') fail(422,'Enter a valid category slug.');
                try {
                    $pdo->prepare('UPDATE categories SET name=?,slug=?,description=?,is_active=?,sort_order=? WHERE id=?')
                        ->execute([$name,$slug,mb_substr(trim((string)($input['description'] ?? '')),0,500) ?: null,empty($input['active'])?0:1,(int)($input['sortOrder'] ?? 0),$id]);
                } catch (PDOException $e) { if ((string)$e->getCode()==='23000') fail(409,'That category name or slug already exists.'); throw $e; }
                audit($user,'category.update',(string)$id,'Category updated'); bump_version(); respond(['ok'=>true]);
    }

    public static function delete(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
                require_write(); $user = require_user(['admin']); $id=(int)$match[1];
                $check=$pdo->prepare('SELECT name FROM categories WHERE id=?'); $check->execute([$id]); $name=$check->fetchColumn();
                if (!$name) fail(404,'Category not found.');
                $assigned=$pdo->prepare('SELECT COUNT(*) FROM products WHERE category_id=?'); $assigned->execute([$id]);
                $count=(int)$assigned->fetchColumn(); $reassign=(int)($_GET['reassignTo'] ?? 0);
                if ($count>0) {
                    if (!$reassign || $reassign===$id) fail(409,'Move the '.$count.' products in this category to another category before deleting it.');
                    $target=$pdo->prepare('SELECT id FROM categories WHERE id=?'); $target->execute([$reassign]);
                    if (!$target->fetchColumn()) fail(422,'Choose a valid category to receive those products.');
                }
                $pdo->beginTransaction();
                try {
                    if ($count>0) $pdo->prepare('UPDATE products SET category_id=? WHERE category_id=?')->execute([$reassign,$id]);
                    $pdo->prepare('DELETE FROM categories WHERE id=?')->execute([$id]);
                    $pdo->commit();
                } catch (Throwable $e) { if ($pdo->inTransaction()) $pdo->rollBack(); throw $e; }
                audit($user,'category.delete',(string)$id,'Category deleted'.($count?'; '.$count.' products reassigned':'')); bump_version(); respond(['ok'=>true,'reassigned'=>$count]);
    }
}
