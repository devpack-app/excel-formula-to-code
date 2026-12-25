<?php
mysqli_report(MYSQLI_REPORT_ERROR | MYSQLI_REPORT_STRICT);
[$host, $port, $user, $password] = explode(':', getenv('MYSQL_DSN')) + [3 => ''];
$db = mysqli_init();
$db->options(MYSQLI_OPT_INT_AND_FLOAT_NATIVE, 1);
$db->real_connect($host, $user, $password, '', (int) $port);
$db->set_charset('utf8mb4');
$db->query('CREATE DATABASE IF NOT EXISTS xl_formula_test CHARACTER SET utf8mb4');
$db->select_db('xl_formula_test');
$job = json_decode(stream_get_contents(STDIN), true);
foreach ($job['tables'] as $t) {
    $db->query("DROP TABLE IF EXISTS $t");
}
foreach ($job['setup'] as $sql) {
    $db->query($sql);
}
$out = [];
foreach ($job['queries'] as $sql) {
    try {
        $out[] = array_column($db->query($sql)->fetch_all(), 0);
    } catch (mysqli_sql_exception $e) {
        $out[] = [['error' => $e->getMessage()]];
    }
}
ini_set('serialize_precision', '17');
echo json_encode($out, JSON_PARTIAL_OUTPUT_ON_ERROR);
