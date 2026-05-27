<?php
/**
 * contact.php — Tay Photo Studio contact form handler
 *
 * POST only. Receives { name, email, phone, session_type, message,
 *                       captcha_question, captcha_answer, website }
 * Validates CAPTCHA by parsing the question and checking the math,
 * then sends email to RECIPIENT.
 *
 * Upload this file to the same directory as contact.html on GoDaddy.
 */

define('RECIPIENT', 'photo@daliadesign.ca');
define('FROM_ADDR', 'noreply@daliadesign.ca');
define('FROM_NAME', 'Tay Photo Studio');

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

function json_error($msg, $code = 400) {
    http_response_code($code);
    echo json_encode(['error' => $msg]);
    exit;
}

/* ── POST: process form ───────────────────────────────────── */

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    json_error('Method not allowed.', 405);
}

// Accept JSON body (sent by fetch) or fall back to form-encoded
$raw = file_get_contents('php://input');
$in  = json_decode($raw, true);
if (!is_array($in)) {
    $in = $_POST;
}

$honeypot = trim($in['website']           ?? '');
$name     = trim($in['name']              ?? '');
$email    = trim($in['email']             ?? '');
$phone    = trim($in['phone']             ?? '');
$session  = trim($in['session_type']      ?? '');
$message  = trim($in['message']           ?? '');
$captcha_q = trim($in['captcha_question'] ?? '');
$captcha_a = trim($in['captcha_answer']   ?? '');

// Honeypot — invisible to humans, bots fill it
if ($honeypot !== '') {
    json_error('Validation failed.');
}

// Required fields
if ($name === '' || $email === '' || $message === '') {
    json_error('Please fill in all required fields.');
}

// Email format
if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
    json_error('Please enter a valid email address.');
}

// CAPTCHA — parse "A + B" from the question and verify submitted answer
if (!is_numeric($captcha_a) || $captcha_q === '') {
    json_error('Please complete the human verification.');
}
$parts = explode('+', $captcha_q);
if (count($parts) !== 2) {
    json_error('Invalid verification question.');
}
$expected = (int)trim($parts[0]) + (int)trim($parts[1]);
if ((int)$captcha_a !== $expected) {
    json_error('Incorrect answer — please try the human check again.');
}

// Sanitise header values (prevent injection)
$safe_name  = preg_replace('/[\r\n\t]/', ' ', $name);
$safe_email = filter_var($email, FILTER_SANITIZE_EMAIL);

$session_labels = [
    'portrait'  => 'Portrait',
    'family'    => 'Family',
    'maternity' => 'Maternity / Newborn',
    'wedding'   => 'Wedding / Engagement',
    'other'     => 'Other',
];
$session_label = $session_labels[$session] ?? 'Not specified';

$subject = 'New inquiry from ' . $safe_name . ' — Tay Photo Studio';

$body  = "New contact form submission\n";
$body .= str_repeat('─', 48) . "\n\n";
$body .= "Name:     $safe_name\n";
$body .= "Email:    $safe_email\n";
$body .= "Phone:    " . ($phone !== '' ? $phone : 'Not provided') . "\n";
$body .= "Session:  $session_label\n\n";
$body .= "Message:\n" . $message . "\n";

$headers = implode("\r\n", [
    'From: ' . FROM_NAME . ' <' . FROM_ADDR . '>',
    'Reply-To: ' . $safe_name . ' <' . $safe_email . '>',
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'X-Mailer: PHP/' . phpversion(),
]);

$sent = mail(RECIPIENT, $subject, $body, $headers, '-f ' . FROM_ADDR);

if ($sent) {
    echo json_encode(['success' => true]);
} else {
    json_error('Message could not be sent. Please email us directly at ' . RECIPIENT . '.', 500);
}
