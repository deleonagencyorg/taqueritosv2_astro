<?php
/**
 * RICOPOP — online leaderboard in ONE PHP file (PHP 7.4+). No database: scores are kept in a JSON file.
 * Ranking online do RICOPOP em UM arquivo PHP (PHP 7.4+). Sem banco de dados: os pontos ficam num arquivo JSON.
 *
 * 1) TURN IT ON / LIGUE: in ricopop.config.js set  ranking: { enabled: true }  (it is OFF by default / vem desligado).
 * 2) INSTALL / INSTALAR: upload the whole `api/` folder next to index.html (FTP). The folder must be writable
 *    (chmod 755 or 775; 777 only if your host requires it). Open  https://yoursite.com/api/ranking.php  : you should
 *    see {"ok":true,"ranking":"ricopop","writable":true,...}. That's it.
 *
 * Without PHP (or if this file is missing) the game keeps a private "your best" board in each player's browser.
 * NOTE / NOTA: the score is sent by the player's browser, so it can never be 100% cheat-proof. The limits below
 * stop the obvious abuse (impossible scores, spam). / A pontuação vem do navegador do jogador; os limites abaixo
 * barram o abuso óbvio (pontuação impossível, spam).
 */

// ---------------------------------------------------------------- SETTINGS / AJUSTES
$TIMEZONE         = 'UTC';   // when the "day" turns over / quando o dia vira: e.g. 'America/Sao_Paulo', 'Europe/Lisbon'
$MAX_TOTAL        = 2000000; // largest total score accepted (50 levels) / maior pontuação total aceita (50 fases)
$MIN_SECONDS      = 15;      // minimum seconds between two submissions of the same player / intervalo mínimo entre envios
$MAX_PER_IP_HOUR  = 200;     // submissions accepted per IP per hour / envios por IP por hora
$TOP              = 50;      // rows returned / linhas devolvidas
$DATA_FILE        = __DIR__ . '/ranking-data.php'; // stored with a PHP header so it can never be downloaded
// ------------------------------------------------------------------------------------

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

const GUARD = "<?php http_response_code(403); exit; ?>\n";
const PERIODS = ['day', 'week', 'month'];

function out($data, $code = 200)
{
    http_response_code($code);
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}

try {
    $tz = new DateTimeZone($TIMEZONE);
} catch (Exception $e) {
    $tz = new DateTimeZone('UTC');
}

/** Key of the current period (the score of a player only counts while the key is the same) and when it ends (ms) */
function period_info($period, $now, $tz)
{
    $d = (new DateTimeImmutable('@' . $now))->setTimezone($tz)->setTime(0, 0);
    if ($period === 'day') {
        return [$d->format('Y-m-d'), $d->modify('+1 day')->getTimestamp() * 1000];
    }
    if ($period === 'week') {
        $start = $d->modify('-' . (((int)$d->format('N')) - 1) . ' day'); // Monday
        return [$start->format('Y-m-d'), $start->modify('+7 day')->getTimestamp() * 1000];
    }
    if ($period === 'month') {
        $start = $d->modify('first day of this month');
        return [$start->format('Y-m'), $start->modify('+1 month')->getTimestamp() * 1000];
    }
    return ['all', null];
}

function valid_pid($v)
{
    return is_string($v) && preg_match('/^[A-Za-z0-9_-]{16,64}$/', $v) === 1;
}

function clean_name($s)
{
    $s = preg_replace('/[^\p{L}\p{N} _-]/u', '', (string)$s);
    $s = trim(preg_replace('/\s+/u', ' ', (string)$s));
    return function_exists('mb_substr') ? mb_substr($s, 0, 12, 'UTF-8') : substr($s, 0, 12);
}

function empty_data()
{
    return ['v' => 1, 'players' => [], 'ips' => []];
}

function parse_data($raw)
{
    $data = $raw !== '' && $raw !== false ? json_decode(substr($raw, strlen(GUARD)), true) : null;
    if (!is_array($data) || !isset($data['players']) || !is_array($data['players'])) {
        return empty_data();
    }
    return $data + ['ips' => []];
}

/** Reads the data file (shared lock). */
function load_data($file)
{
    if (!is_file($file)) {
        return empty_data();
    }
    $fh = @fopen($file, 'rb');
    if (!$fh) {
        return empty_data();
    }
    flock($fh, LOCK_SH);
    $raw = stream_get_contents($fh);
    flock($fh, LOCK_UN);
    fclose($fh);
    return parse_data($raw);
}

/** Score of a player in a period (null = did not play in the current period) */
function score_in($p, $period, $now, $tz)
{
    if ($period === 'all') {
        return isset($p['a']) ? (int)$p['a'] : null;
    }
    list($key) = period_info($period, $now, $tz);
    $b = $p['b'][$period] ?? null;
    return is_array($b) && $b[0] === $key ? (int)$b[1] : null;
}

function board($data, $period, $pid, $now, $tz, $top)
{
    $rows = [];
    foreach ($data['players'] as $id => $p) {
        $s = score_in($p, $period, $now, $tz);
        if ($s !== null && $s > 0) {
            $rows[] = ['pid' => $id, 'name' => $p['n'], 'score' => $s, 't' => $p['t'] ?? 0];
        }
    }
    usort($rows, function ($a, $b) {
        return [$b['score'], $a['t']] <=> [$a['score'], $b['t']]; // higher score first; on a tie, who got there first
    });
    $list = [];
    $prev = null;
    $prevRank = 0;
    $me = null;
    foreach ($rows as $i => $r) {
        $rank = ($prev !== null && $r['score'] === $prev) ? $prevRank : $i + 1; // ties share the position
        $prev = $r['score'];
        $prevRank = $rank;
        $isMe = $pid !== null && $r['pid'] === $pid;
        if ($isMe) {
            $me = ['rank' => $rank, 'score' => $r['score']];
        }
        if ($i < $top) {
            $list[] = ['rank' => $rank, 'name' => $r['name'], 'score' => $r['score'], 'me' => $isMe];
        }
    }
    list(, $endsAt) = period_info($period, $now, $tz);
    return ['ok' => true, 'period' => $period, 'resetsAt' => $endsAt, 'total' => count($rows), 'entries' => $list, 'me' => $me];
}

$now = time();
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

// ---------------------------------------------------------------- GET
if ($method === 'GET') {
    $period = $_GET['period'] ?? null;
    if ($period === null) { // health check: open this file in the browser
        $dir = dirname($DATA_FILE);
        out(['ok' => true, 'ranking' => 'ricopop', 'writable' => is_file($DATA_FILE) ? is_writable($DATA_FILE) : is_writable($dir), 'php' => PHP_VERSION, 'timezone' => $tz->getName()]);
    }
    if (!in_array($period, ['day', 'week', 'month', 'all'], true)) {
        $period = 'day';
    }
    $pid = isset($_GET['pid']) && valid_pid($_GET['pid']) ? $_GET['pid'] : null;
    $limit = max(1, min($TOP, (int)($_GET['limit'] ?? $TOP)));
    out(board(load_data($DATA_FILE), $period, $pid, $now, $tz, $limit));
}

// ---------------------------------------------------------------- POST: submit a score / change the name
if ($method !== 'POST') {
    out(['ok' => false, 'error' => 'method'], 405);
}
$in = json_decode(file_get_contents('php://input') ?: '', true);
if (!is_array($in) || !valid_pid($in['pid'] ?? null)) {
    out(['ok' => false, 'error' => 'bad request'], 400);
}
$pid = $in['pid'];
$action = $in['action'] ?? 'submit';
if (!in_array($action, ['submit', 'name'], true)) {
    out(['ok' => false, 'error' => 'bad request'], 400);
}
$name = clean_name($in['name'] ?? '');
$total = 0;
if ($action === 'submit') {
    $total = (int)round((float)($in['total'] ?? 0));
    if ($total < 1 || $total > $MAX_TOTAL) {
        out(['ok' => false, 'error' => 'points'], 422);
    }
} elseif ($name === '') {
    out(['ok' => false, 'error' => 'nick'], 422);
}
$ip = hash('sha256', ($_SERVER['HTTP_CF_CONNECTING_IP'] ?? $_SERVER['REMOTE_ADDR'] ?? '') . 'ricopop'); // behind Cloudflare the real IP comes in this header

$fh = @fopen($DATA_FILE, 'c+');
if (!$fh) {
    out(['ok' => false, 'error' => 'not writable'], 500);
}
flock($fh, LOCK_EX);
$data = parse_data(stream_get_contents($fh));
$p = $data['players'][$pid] ?? null;

if ($action === 'submit') {
    // limits (against spam)
    $last = $p['s'] ?? 0;
    $hits = array_values(array_filter($data['ips'][$ip] ?? [], function ($t) use ($now) { return $t > $now - 3600; }));
    if ($now - $last < $MIN_SECONDS || count($hits) >= $MAX_PER_IP_HOUR) {
        flock($fh, LOCK_UN);
        fclose($fh);
        out(['ok' => false, 'error' => 'slow down'], 429);
    }
    $hits[] = $now;
    $data['ips'][$ip] = $hits;
    foreach ($data['ips'] as $k => $v) { // forget old IPs
        if (!$v || end($v) < $now - 3600) {
            unset($data['ips'][$k]);
        }
    }
    if ($p === null) {
        $p = ['n' => $name !== '' ? $name : 'Player ' . random_int(1000, 9999), 'a' => 0, 't' => $now, 's' => 0, 'b' => []];
    }
    if ($name !== '') {
        $p['n'] = $name;
    }
    $p['s'] = $now;
    if ($total > (int)$p['a']) {
        $p['a'] = $total;
        $p['t'] = $now;
    }
    foreach (PERIODS as $per) {
        list($key) = period_info($per, $now, $tz);
        $b = $p['b'][$per] ?? null;
        if (!is_array($b) || $b[0] !== $key) {
            $p['b'][$per] = [$key, $total];
        } elseif ($total > $b[1]) {
            $p['b'][$per] = [$key, $total];
        }
    }
    $data['players'][$pid] = $p;
} else { // rename: also applies to the scores the player already has
    if ($p === null) {
        $p = ['n' => $name, 'a' => 0, 't' => $now, 's' => 0, 'b' => []];
    }
    $p['n'] = $name;
    $data['players'][$pid] = $p;
}

ftruncate($fh, 0);
rewind($fh);
fwrite($fh, GUARD . json_encode($data, JSON_UNESCAPED_UNICODE));
fflush($fh);
flock($fh, LOCK_UN);
fclose($fh);

$res = ['ok' => true, 'name' => $p['n'], 'score' => (int)$p['a']];
foreach (['day', 'week', 'month', 'all'] as $per) {
    $b = board($data, $per, $pid, $now, $tz, 0);
    $res[$per] = $b['me'] ? ['rank' => $b['me']['rank'], 'score' => $b['me']['score']] : null;
}
out($res);
