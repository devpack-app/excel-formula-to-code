<?php
// Each generated file gets its own namespace, which also proves the output works inside one (Laravel, Symfony).
error_reporting(E_ALL);
ini_set('serialize_precision', '17');
set_error_handler(function ($no, $msg) {
    throw new ErrorException($msg);
});

function dec($v)
{
    if (!is_array($v)) {
        return $v;
    }
    return isset($v['d']) ? new DateTime($v['d']) : array_map('dec', $v);
}

function enc($v)
{
    if ($v instanceof DateTimeInterface) {
        return ['d' => $v->format('Y-m-d'), 't' => ($v->format('G') * 60 + $v->format('i')) / 1440];
    }
    return is_float($v) && !is_finite($v) ? ['error' => (string) $v] : $v;
}

$out = [];
foreach (json_decode(stream_get_contents(STDIN), true) as $i => $job) {
    $res = [];
    try {
        eval("namespace T$i;\n" . preg_replace('/^<\?php/', '', $job['code']));
    } catch (Throwable $e) {
        $out[] = array_fill(0, count($job['calls']), ['error' => 'SYNTAX ' . $e->getMessage()]);
        continue;
    }
    foreach ($job['calls'] as $args) {
        try {
            $res[] = enc(("T$i\\calculate")(...array_map('dec', $args)));
        } catch (Throwable $e) {
            $res[] = ['error' => get_class($e) . ': ' . $e->getMessage()];
        }
    }
    $out[] = $res;
}
echo json_encode($out, JSON_PRESERVE_ZERO_FRACTION | JSON_PARTIAL_OUTPUT_ON_ERROR);
