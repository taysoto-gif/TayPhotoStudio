<?php
// ── Session / config ──────────────────────────────────────
error_reporting(0);
@ini_set('display_errors', 0);

session_name('tay_admin');
@ini_set('session.cookie_httponly', 1);
@ini_set('session.use_strict_mode', 1);
session_start();

define('ADMIN_USER',   'admin');
define('ADMIN_PASS',   'support*1');
define('SESSION_TTL',  30 * 60);
define('GALLERY_TTL',  8 * 60 * 60);

$BASE = dirname(__DIR__);
define('DATA_DIR',        $BASE . '/data');
define('PORTFOLIO_DIR',   $BASE . '/images/portfolio');
define('SITE_DIR',        $BASE . '/images/site');
define('PHOTOSHOOTS_DIR', $BASE . '/images/photoshoots');

$ALLOWED_EXT = ['jpg', 'jpeg', 'png', 'gif', 'webp'];
$MIME = [
    'jpg'  => 'image/jpeg',
    'jpeg' => 'image/jpeg',
    'png'  => 'image/png',
    'gif'  => 'image/gif',
    'webp' => 'image/webp',
];

// ── Output helpers ───────────────────────────────────────
function json_out($status, $data) {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($data);
    exit;
}
function json_ok($data = null) { json_out(200, $data !== null ? $data : ['ok' => true]); }
function json_err($msg, $status = 400) { json_out($status, ['error' => $msg]); }

// ── File helpers ─────────────────────────────────────────
function safe_name($filename) {
    return preg_replace('/[^a-zA-Z0-9._-]/', '_', basename($filename));
}
function decode_b64($data) {
    $data = preg_replace('/^data:[^;]+;base64,/', '', (string)$data);
    $bytes = base64_decode($data, true);
    return ($bytes === false) ? null : $bytes;
}
function hash_pw($pw, $id) { return hash('sha256', $pw . $id); }
function gen_id() { return bin2hex(random_bytes(8)); }

function load_json($path, $default = []) {
    if (!file_exists($path)) return $default;
    $d = json_decode(file_get_contents($path), true);
    return ($d !== null) ? $d : $default;
}
function save_json($path, $data) {
    file_put_contents($path, json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
}

function load_portfolio() {
    $items = load_json(DATA_DIR . '/portfolio.json', []);
    return array_map(function($item) {
        if (is_string($item)) return ['filename'=>$item,'alt'=>'','featured'=>false,'categories'=>[]];
        return array_merge(['alt'=>'','featured'=>false,'categories'=>[]], $item);
    }, $items);
}
function save_portfolio($list) { save_json(DATA_DIR . '/portfolio.json', $list); }

function load_settings() {
    return load_json(DATA_DIR . '/site-settings.json',
        ['logo'=>['type'=>'text','image'=>null,'text'=>'Tay Photo Studio'],'siteImages'=>[]]);
}
function save_settings($s) { save_json(DATA_DIR . '/site-settings.json', $s); }

function load_shoots() { return load_json(DATA_DIR . '/photoshoots.json', []); }
function save_shoots($list) { save_json(DATA_DIR . '/photoshoots.json', $list); }

function load_page_content() { return load_json(DATA_DIR . '/page-content.json', new stdClass()); }
function save_page_content($d) { save_json(DATA_DIR . '/page-content.json', $d); }

function load_social_links() { return load_json(DATA_DIR . '/social-links.json', []); }
function save_social_links($d) { save_json(DATA_DIR . '/social-links.json', $d); }

// ── Auth helpers ─────────────────────────────────────────
function is_admin_auth() {
    if (empty($_SESSION['admin_exp'])) return false;
    if (time() > $_SESSION['admin_exp']) { unset($_SESSION['admin_exp']); return false; }
    $_SESSION['admin_exp'] = time() + SESSION_TTL;
    return true;
}
function gallery_auth() {
    if (empty($_SESSION['gallery_shoot_id']) || empty($_SESSION['gallery_exp'])) return null;
    if (time() > $_SESSION['gallery_exp']) {
        unset($_SESSION['gallery_shoot_id'], $_SESSION['gallery_exp']);
        return null;
    }
    return $_SESSION['gallery_shoot_id'];
}

// ── Request ──────────────────────────────────────────────
$route  = isset($_GET['r']) ? rtrim($_GET['r'], '/') : '';
$method = $_SERVER['REQUEST_METHOD'];
$body   = json_decode(file_get_contents('php://input'), true) ?: [];

// ── POST /api/login ───────────────────────────────────────
if ($method === 'POST' && $route === '/api/login') {
    if (($body['username'] ?? '') === ADMIN_USER && ($body['password'] ?? '') === ADMIN_PASS) {
        session_regenerate_id(true);
        $_SESSION['admin_exp'] = time() + SESSION_TTL;
        json_ok(['token' => 'session']);
    }
    json_err('Invalid credentials', 401);
}

// ── POST /api/logout ──────────────────────────────────────
if ($method === 'POST' && $route === '/api/logout') {
    unset($_SESSION['admin_exp']);
    json_ok();
}

// ── POST /api/gallery/login ───────────────────────────────
if ($method === 'POST' && $route === '/api/gallery/login') {
    $username = trim($body['username'] ?? '');
    $password = $body['password'] ?? '';
    $shoots = load_shoots();
    $shoot = null;
    foreach ($shoots as $s) {
        if ($s['username'] === $username) { $shoot = $s; break; }
    }
    if (!$shoot || $shoot['passwordHash'] !== hash_pw($password, $shoot['id'])) {
        json_err('Invalid credentials', 401);
    }
    session_regenerate_id(true);
    $_SESSION['gallery_shoot_id'] = $shoot['id'];
    $_SESSION['gallery_exp']      = time() + GALLERY_TTL;
    json_ok([
        'token'      => 'session',
        'name'       => $shoot['name'],
        'date'       => $shoot['date'],
        'photoCount' => count($shoot['photos'] ?? []),
    ]);
}

// ── POST /api/gallery/logout ──────────────────────────────
if ($method === 'POST' && $route === '/api/gallery/logout') {
    unset($_SESSION['gallery_shoot_id'], $_SESSION['gallery_exp']);
    json_ok();
}

// ── GET /api/gallery/photos ───────────────────────────────
if ($method === 'GET' && $route === '/api/gallery/photos') {
    $shootId = gallery_auth();
    if (!$shootId) json_err('Unauthorized', 401);
    $shoots = load_shoots();
    $shoot = null;
    foreach ($shoots as $s) { if ($s['id'] === $shootId) { $shoot = $s; break; } }
    if (!$shoot) json_err('Not found', 404);
    json_ok(['name'=>$shoot['name'],'date'=>$shoot['date'],'photos'=>($shoot['photos']??[])]);
}

// ── GET /api/gallery/photo/{filename} ────────────────────
if ($method === 'GET' && strpos($route, '/api/gallery/photo/') === 0) {
    $shootId = gallery_auth();
    if (!$shootId) { http_response_code(401); echo 'Unauthorized'; exit; }
    $filename = safe_name(rawurldecode(substr($route, strlen('/api/gallery/photo/'))));
    $filepath = PHOTOSHOOTS_DIR . '/' . $shootId . '/' . $filename;
    if (!file_exists($filepath)) { http_response_code(404); echo 'Not found'; exit; }
    $ext  = strtolower(pathinfo($filename, PATHINFO_EXTENSION));
    $mime = $MIME[$ext] ?? 'application/octet-stream';
    header('Content-Type: ' . $mime);
    header('Content-Length: ' . filesize($filepath));
    header('Cache-Control: private, max-age=3600');
    if (($_GET['download'] ?? '') === '1') {
        header('Content-Disposition: attachment; filename="' . $filename . '"');
    }
    readfile($filepath);
    exit;
}

// ── Admin auth gate (all routes below require admin) ──────
if (!is_admin_auth()) json_err('Unauthorized', 401);

// ── GET /api/check-session ────────────────────────────────
if ($method === 'GET' && $route === '/api/check-session') {
    json_ok();
}

// ── GET /api/photos ───────────────────────────────────────
if ($method === 'GET' && $route === '/api/photos') {
    json_ok(load_portfolio());
}

// ── POST /api/upload ──────────────────────────────────────
if ($method === 'POST' && $route === '/api/upload') {
    $filename = $body['filename'] ?? '';
    $ext = strtolower(pathinfo($filename, PATHINFO_EXTENSION));
    if (!in_array($ext, $ALLOWED_EXT)) json_err('Unsupported file type');
    $safe  = safe_name($filename);
    $bytes = decode_b64($body['data'] ?? '');
    if ($bytes === null) json_err('Invalid image data');
    if (!is_dir(PORTFOLIO_DIR)) mkdir(PORTFOLIO_DIR, 0755, true);
    if (file_put_contents(PORTFOLIO_DIR . '/' . $safe, $bytes) === false) json_err('Write failed', 500);
    $list  = load_portfolio();
    $found = false;
    foreach ($list as $item) { if ($item['filename'] === $safe) { $found = true; break; } }
    if (!$found) {
        $list[] = ['filename'=>$safe,'alt'=>'','featured'=>false,'categories'=>[]];
        save_portfolio($list);
    }
    json_ok(['filename' => $safe]);
}

// ── PUT /api/photos/{filename} ────────────────────────────
if ($method === 'PUT' && preg_match('#^/api/photos/(.+)$#', $route, $m)) {
    $filename = rawurldecode($m[1]);
    $list = load_portfolio();
    $idx  = -1;
    foreach ($list as $i => $item) { if ($item['filename'] === $filename) { $idx = $i; break; } }
    if ($idx === -1) json_err('Not found', 404);
    if (array_key_exists('featured', $body))   $list[$idx]['featured']   = (bool)$body['featured'];
    if (isset($body['categories']) && is_array($body['categories'])) $list[$idx]['categories'] = $body['categories'];
    if (array_key_exists('alt', $body))         $list[$idx]['alt']        = (string)$body['alt'];
    save_portfolio($list);
    json_ok($list[$idx]);
}

// ── DELETE /api/photos/{filename} ─────────────────────────
if ($method === 'DELETE' && preg_match('#^/api/photos/(.+)$#', $route, $m)) {
    $filename = rawurldecode($m[1]);
    $filepath = PORTFOLIO_DIR . '/' . $filename;
    if (file_exists($filepath)) @unlink($filepath);
    $list = array_values(array_filter(load_portfolio(), function($p) use ($filename) {
        return $p['filename'] !== $filename;
    }));
    save_portfolio($list);
    json_ok();
}

// ── GET /api/settings ─────────────────────────────────────
if ($method === 'GET' && $route === '/api/settings') {
    json_ok(load_settings());
}

// ── PUT /api/settings ─────────────────────────────────────
if ($method === 'PUT' && $route === '/api/settings') {
    save_settings($body);
    json_ok();
}

// ── POST /api/upload-site-asset ───────────────────────────
if ($method === 'POST' && $route === '/api/upload-site-asset') {
    $filename = $body['filename'] ?? '';
    $ext = strtolower(pathinfo($filename, PATHINFO_EXTENSION));
    if (!in_array($ext, $ALLOWED_EXT)) json_err('Unsupported file type');
    $safe  = safe_name($filename);
    $bytes = decode_b64($body['data'] ?? '');
    if ($bytes === null) json_err('Invalid image data');
    if (!is_dir(SITE_DIR)) mkdir(SITE_DIR, 0755, true);
    if (file_put_contents(SITE_DIR . '/' . $safe, $bytes) === false) json_err('Write failed', 500);
    if (!empty($body['slot'])) {
        $s = load_settings();
        if ($body['slot'] === 'logo') {
            $s['logo']['image'] = $safe;
        } else {
            if (!isset($s['siteImages'])) $s['siteImages'] = [];
            $s['siteImages'][$body['slot']] = $safe;
        }
        save_settings($s);
    }
    json_ok(['filename' => $safe]);
}

// ── GET /api/photoshoots ──────────────────────────────────
if ($method === 'GET' && $route === '/api/photoshoots') {
    $result = array_map(function($s) {
        return [
            'id'         => $s['id'],
            'name'       => $s['name'],
            'date'       => $s['date'],
            'username'   => $s['username'],
            'photoCount' => count($s['photos'] ?? []),
            'createdAt'  => $s['createdAt'] ?? '',
        ];
    }, load_shoots());
    json_ok($result);
}

// ── POST /api/photoshoots ─────────────────────────────────
if ($method === 'POST' && $route === '/api/photoshoots') {
    $name     = trim($body['name'] ?? '');
    $username = trim($body['username'] ?? '');
    $password = $body['password'] ?? '';
    if (!$name || !$username || !$password) json_err('name, username and password are required');
    $list = load_shoots();
    foreach ($list as $s) { if ($s['username'] === $username) json_err('username already exists'); }
    $id    = gen_id();
    $shoot = [
        'id'           => $id,
        'name'         => $name,
        'date'         => $body['date'] ?? '',
        'username'     => $username,
        'passwordHash' => hash_pw($password, $id),
        'photos'       => [],
        'createdAt'    => date('c'),
    ];
    $dir = PHOTOSHOOTS_DIR . '/' . $id;
    if (!is_dir($dir)) mkdir($dir, 0755, true);
    $list[] = $shoot;
    save_shoots($list);
    http_response_code(201);
    json_out(201, ['id'=>$id,'name'=>$name,'date'=>$shoot['date'],'username'=>$username,'photoCount'=>0,'createdAt'=>$shoot['createdAt']]);
}

// ── PUT /api/photoshoots/{id} ─────────────────────────────
if ($method === 'PUT' && preg_match('#^/api/photoshoots/([^/]+)$#', $route, $m)) {
    $id   = $m[1];
    $list = load_shoots();
    $idx  = -1;
    foreach ($list as $i => $s) { if ($s['id'] === $id) { $idx = $i; break; } }
    if ($idx === -1) json_err('Not found', 404);
    if (!empty($body['name']))     $list[$idx]['name']     = $body['name'];
    if (array_key_exists('date', $body)) $list[$idx]['date'] = $body['date'];
    if (!empty($body['username'])) {
        foreach ($list as $i => $s) {
            if ($i !== $idx && $s['username'] === $body['username']) json_err('username already in use');
        }
        $list[$idx]['username'] = $body['username'];
    }
    if (!empty($body['password'])) $list[$idx]['passwordHash'] = hash_pw($body['password'], $id);
    save_shoots($list);
    json_ok();
}

// ── DELETE /api/photoshoots/{id} ──────────────────────────
if ($method === 'DELETE' && preg_match('#^/api/photoshoots/([^/]+)$#', $route, $m)) {
    $id   = $m[1];
    $list = load_shoots();
    $idx  = -1;
    foreach ($list as $i => $s) { if ($s['id'] === $id) { $idx = $i; break; } }
    if ($idx === -1) json_err('Not found', 404);
    $dir = PHOTOSHOOTS_DIR . '/' . $id;
    if (is_dir($dir)) {
        foreach (glob($dir . '/*') ?: [] as $f) @unlink($f);
        @rmdir($dir);
    }
    array_splice($list, $idx, 1);
    save_shoots($list);
    json_ok();
}

// ── POST /api/photoshoots/{id}/upload ─────────────────────
if ($method === 'POST' && preg_match('#^/api/photoshoots/([^/]+)/upload$#', $route, $m)) {
    $id       = $m[1];
    $filename = $body['filename'] ?? '';
    $ext = strtolower(pathinfo($filename, PATHINFO_EXTENSION));
    if (!in_array($ext, $ALLOWED_EXT)) json_err('Unsupported file type');
    $safe  = safe_name($filename);
    $dir   = PHOTOSHOOTS_DIR . '/' . $id;
    if (!is_dir($dir)) json_err('Shoot not found', 404);
    $bytes = decode_b64($body['data'] ?? '');
    if ($bytes === null) json_err('Invalid image data');
    if (file_put_contents($dir . '/' . $safe, $bytes) === false) json_err('Write failed', 500);
    $list = load_shoots();
    foreach ($list as &$s) {
        if ($s['id'] === $id) {
            if (!in_array($safe, $s['photos'] ?? [])) $s['photos'][] = $safe;
            break;
        }
    }
    unset($s);
    save_shoots($list);
    json_ok(['filename' => $safe]);
}

// ── DELETE /api/photoshoots/{id}/photos/{filename} ────────
if ($method === 'DELETE' && preg_match('#^/api/photoshoots/([^/]+)/photos/(.+)$#', $route, $m)) {
    $id       = $m[1];
    $filename = basename(rawurldecode($m[2]));
    $filepath = PHOTOSHOOTS_DIR . '/' . $id . '/' . $filename;
    if (file_exists($filepath)) @unlink($filepath);
    $list = load_shoots();
    foreach ($list as &$s) {
        if ($s['id'] === $id) {
            $s['photos'] = array_values(array_filter($s['photos'] ?? [], function($f) use ($filename) {
                return $f !== $filename;
            }));
            break;
        }
    }
    unset($s);
    save_shoots($list);
    json_ok();
}

// ── GET /api/photoshoots/{id}/photo/{filename} ────────────
// Admin view of private shoot photos (admin-authenticated)
if ($method === 'GET' && preg_match('#^/api/photoshoots/([^/]+)/photo/(.+)$#', $route, $m)) {
    $id       = $m[1];
    $filename = safe_name(rawurldecode($m[2]));
    $filepath = PHOTOSHOOTS_DIR . '/' . $id . '/' . $filename;
    if (!file_exists($filepath)) { http_response_code(404); echo 'Not found'; exit; }
    $ext  = strtolower(pathinfo($filename, PATHINFO_EXTENSION));
    $mime = $MIME[$ext] ?? 'application/octet-stream';
    header('Content-Type: ' . $mime);
    header('Content-Length: ' . filesize($filepath));
    header('Cache-Control: private, max-age=3600');
    readfile($filepath);
    exit;
}

// ── GET /api/page-content ─────────────────────────────────
if ($method === 'GET' && $route === '/api/page-content') {
    json_ok(load_page_content());
}

// ── PUT /api/page-content ─────────────────────────────────
if ($method === 'PUT' && $route === '/api/page-content') {
    save_page_content($body);
    json_ok();
}

// ── GET /api/social-links ─────────────────────────────────
if ($method === 'GET' && $route === '/api/social-links') {
    json_ok(load_social_links());
}

// ── PUT /api/social-links ─────────────────────────────────
if ($method === 'PUT' && $route === '/api/social-links') {
    if (!is_array($body)) json_err('Expected array');
    save_social_links($body);
    json_ok();
}

// ── 404 ───────────────────────────────────────────────────
json_err('Not found', 404);
