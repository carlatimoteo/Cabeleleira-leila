<?php
/**
 * Backend PHP - Cabeleireira Leila
 * Faz a ponte entre o front-end e o Supabase (PostgREST).
 * As chaves ficam em variáveis de ambiente (Vercel), nunca no código.
 *
 * GET  ?acao=buscar&telefone=...   -> lista agendamentos do telefone
 * GET  ?acao=ocupados&data=...     -> horários já reservados na data
 * POST                              -> cria agendamento
 * PUT  ?id=...                      -> altera agendamento
 */

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');

$SUPABASE_URL = rtrim(getenv('SUPABASE_URL') ?: '', '/');
$SUPABASE_KEY = getenv('SUPABASE_SERVICE_KEY') ?: '';
$TABELA = 'agendamentos';

function responder(int $codigo, array $corpo): void {
    http_response_code($codigo);
    echo json_encode($corpo, JSON_UNESCAPED_UNICODE);
    exit;
}

if (!$SUPABASE_URL || !$SUPABASE_KEY) {
    responder(500, ['erro' => 'Servidor sem configuração do banco de dados.']);
}

function supabase(string $metodo, string $caminho, ?array $corpo = null): array {
    global $SUPABASE_URL, $SUPABASE_KEY;
    $ch = curl_init($SUPABASE_URL . '/rest/v1/' . $caminho);
    $headers = [
        'apikey: ' . $SUPABASE_KEY,
        'Content-Type: application/json',
        'Prefer: return=representation',
    ];
    // Chaves antigas (service_role) são JWT e vão no Authorization.
    // Chaves novas (sb_secret_...) usam apenas o header apikey.
    if (strpos($SUPABASE_KEY, 'eyJ') === 0) {
        $headers[] = 'Authorization: Bearer ' . $SUPABASE_KEY;
    }
    curl_setopt_array($ch, [
        CURLOPT_CUSTOMREQUEST  => $metodo,
        CURLOPT_HTTPHEADER     => $headers,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT        => 15,
    ]);
    if ($corpo !== null) {
        curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($corpo, JSON_UNESCAPED_UNICODE));
    }
    $resp = curl_exec($ch);
    $codigo = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    return ['codigo' => $codigo, 'dados' => json_decode($resp ?: '[]', true)];
}

function validar(array $d, bool $parcial = false): array {
    $erros = [];
    $limpo = [];

    if (!$parcial || isset($d['nome'])) {
        $nome = trim((string)($d['nome'] ?? ''));
        if (mb_strlen($nome) < 3 || mb_strlen($nome) > 100) $erros[] = 'Nome inválido.';
        $limpo['nome'] = $nome;
    }
    if (!$parcial || isset($d['telefone'])) {
        $tel = preg_replace('/\D/', '', (string)($d['telefone'] ?? ''));
        if (strlen($tel) < 10 || strlen($tel) > 11) $erros[] = 'Telefone inválido.';
        $limpo['telefone'] = $tel;
    }
    if (array_key_exists('email', $d)) {
        $email = trim((string)$d['email']);
        if ($email !== '' && !filter_var($email, FILTER_VALIDATE_EMAIL)) $erros[] = 'E-mail inválido.';
        $limpo['email'] = $email !== '' ? $email : null;
    }
    if (!$parcial || isset($d['servico'])) {
        $servicos = ['Corte & Escova', 'Coloração & Mechas', 'Manicure & Pedicure', 'Maquiagem', 'Hidratação / Tratamento'];
        $s = html_entity_decode((string)($d['servico'] ?? ''));
        if (!in_array($s, $servicos, true)) $erros[] = 'Serviço inválido.';
        $limpo['servico'] = $s;
    }
    if (!$parcial || isset($d['data'])) {
        $data = (string)($d['data'] ?? '');
        $dt = DateTime::createFromFormat('Y-m-d', $data);
        if (!$dt || $dt->format('Y-m-d') !== $data) {
            $erros[] = 'Data inválida.';
        } else {
            if ($data < date('Y-m-d')) $erros[] = 'A data não pode ser no passado.';
            if (in_array((int)$dt->format('w'), [0, 1], true)) $erros[] = 'Fechado aos domingos e segundas.';
        }
        $limpo['data'] = $data;
    }
    if (!$parcial || isset($d['horario'])) {
        $h = (string)($d['horario'] ?? '');
        if (!preg_match('/^(09|1[0-8]):00$/', $h)) $erros[] = 'Horário inválido.';
        $limpo['horario'] = $h;
    }
    if (array_key_exists('observacoes', $d)) {
        $o = trim((string)$d['observacoes']);
        $limpo['observacoes'] = $o !== '' ? mb_substr($o, 0, 300) : null;
    }
    if (isset($d['status'])) {
        if (!in_array($d['status'], ['confirmado', 'cancelado'], true)) $erros[] = 'Status inválido.';
        $limpo['status'] = $d['status'];
    }
    return [$limpo, $erros];
}

function horarioLivre(string $data, string $horario, ?string $ignorarId = null): bool {
    $q = 'agendamentos?select=id&data=eq.' . rawurlencode($data)
       . '&horario=eq.' . rawurlencode($horario . ':00')
       . '&status=eq.confirmado';
    if ($ignorarId) $q .= '&id=neq.' . rawurlencode($ignorarId);
    $r = supabase('GET', $q);
    return $r['codigo'] === 200 && count($r['dados']) === 0;
}

$metodo = $_SERVER['REQUEST_METHOD'];
$acao = $_GET['acao'] ?? '';

/* ---------- READ ---------- */
if ($metodo === 'GET') {
    if ($acao === 'buscar') {
        $tel = preg_replace('/\D/', '', $_GET['telefone'] ?? '');
        if (strlen($tel) < 10) responder(400, ['erro' => 'Telefone inválido.']);
        $r = supabase('GET', 'agendamentos?select=*&telefone=eq.' . $tel . '&order=data.desc,horario.desc');
        if ($r['codigo'] !== 200) responder(502, ['erro' => 'Erro ao consultar o banco.']);
        responder(200, ['dados' => $r['dados']]);
    }
    if ($acao === 'ocupados') {
        $data = $_GET['data'] ?? '';
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $data)) responder(400, ['erro' => 'Data inválida.']);
        $r = supabase('GET', 'agendamentos?select=horario&status=eq.confirmado&data=eq.' . rawurlencode($data));
        if ($r['codigo'] !== 200) responder(502, ['erro' => 'Erro ao consultar o banco.']);
        $ocupados = array_map(fn($x) => substr($x['horario'], 0, 5), $r['dados']);
        responder(200, ['ocupados' => $ocupados]);
    }
    responder(400, ['erro' => 'Ação inválida.']);
}

$corpo = json_decode(file_get_contents('php://input'), true);
if (!is_array($corpo)) responder(400, ['erro' => 'Corpo da requisição inválido.']);

/* ---------- CREATE ---------- */
if ($metodo === 'POST') {
    [$dados, $erros] = validar($corpo);
    if ($erros) responder(422, ['erro' => implode(' ', $erros)]);
    if (!horarioLivre($dados['data'], $dados['horario'])) {
        responder(409, ['erro' => 'Esse horário já foi reservado. Escolha outro.']);
    }
    $dados['status'] = 'confirmado';
    $r = supabase('POST', 'agendamentos', $dados);
    if ($r['codigo'] !== 201) responder(502, ['erro' => 'Não foi possível salvar o agendamento.']);
    responder(201, ['dados' => $r['dados'][0] ?? null]);
}

/* ---------- UPDATE ---------- */
if ($metodo === 'PUT') {
    $id = $_GET['id'] ?? '';
    if (!preg_match('/^[0-9]+$/', $id)) responder(400, ['erro' => 'ID inválido.']);

    [$dados, $erros] = validar($corpo, true);
    if ($erros) responder(422, ['erro' => implode(' ', $erros)]);
    if (!$dados) responder(400, ['erro' => 'Nada para alterar.']);

    if (isset($dados['data'], $dados['horario']) && !horarioLivre($dados['data'], $dados['horario'], $id)) {
        responder(409, ['erro' => 'Esse horário já foi reservado. Escolha outro.']);
    }
    $r = supabase('PATCH', 'agendamentos?id=eq.' . $id, $dados);
    if ($r['codigo'] !== 200) responder(502, ['erro' => 'Não foi possível alterar o agendamento.']);
    if (!$r['dados']) responder(404, ['erro' => 'Agendamento não encontrado.']);
    responder(200, ['dados' => $r['dados'][0]]);
}

responder(405, ['erro' => 'Método não permitido.']);
