import nodemailer from "nodemailer";

// Email abstraction layer. Providers, in priority order:
//   1. EmailJS (https://www.emailjs.com) via REST API — no SMTP needed.
//      EMAILJS_SERVICE_ID, EMAILJS_TEMPLATE_ID, EMAILJS_PUBLIC_KEY, EMAILJS_PRIVATE_KEY
//   2. Any SMTP provider (Resend, Brevo, Mailtrap, Gmail app passwords, ...):
//      SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, EMAIL_FROM
//   3. Console log (local dev) so auth flows remain fully testable offline.
//
// EmailJS setup: enable "Allow EmailJS API for non-browser applications" in
// Account -> Security, and create ONE template whose fields are entirely
// variable-driven so all app emails can flow through it:
//   To Email: {{to_email}}   Subject: {{subject}}   Content: {{{message_html}}}
// (triple braces so the HTML renders instead of being escaped)

const EMAILJS_URL = "https://api.emailjs.com/api/v1.0/email/send";

const emailJsConfigured = () =>
  Boolean(
    process.env.EMAILJS_SERVICE_ID &&
      process.env.EMAILJS_PUBLIC_KEY &&
      process.env.EMAILJS_PRIVATE_KEY &&
      // At least one template must exist: the generic default or a per-type one.
      (process.env.EMAILJS_TEMPLATE_ID ||
        process.env.EMAILJS_TEMPLATE_ID_RESET ||
        process.env.EMAILJS_TEMPLATE_ID_WELCOME)
  );

const sendViaEmailJs = async ({ to, subject, html, text, templateId, params }) => {
  const response = await fetch(EMAILJS_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      service_id: process.env.EMAILJS_SERVICE_ID,
      template_id: templateId || process.env.EMAILJS_TEMPLATE_ID,
      user_id: process.env.EMAILJS_PUBLIC_KEY,
      accessToken: process.env.EMAILJS_PRIVATE_KEY,
      template_params: {
        to_email: to,
        subject,
        // Full pre-rendered HTML (passthrough templates use {{{message_html}}}).
        message_html: html || (text ? `<pre>${text}</pre>` : ""),
        message_text: text || "",
        from_name: process.env.EMAIL_FROM_NAME || "Integrals",
        // Discrete fields (name, reset_url, ...) for templates designed in EmailJS.
        ...(params || {}),
      },
    }),
  });
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`EmailJS responded ${response.status}: ${body.slice(0, 300)}`);
  }
  return { delivered: true, provider: "emailjs" };
};

let transporter = null;

const smtpConfigured = () =>
  Boolean(process.env.SMTP_HOST && process.env.SMTP_USER);

const getTransporter = () => {
  if (!transporter && smtpConfigured()) {
    const port = Number(process.env.SMTP_PORT) || 587;
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
    });
  }
  return transporter;
};

export const sendEmail = async ({ to, subject, html, text, templateId, params }) => {
  if (emailJsConfigured()) {
    return sendViaEmailJs({ to, subject, html, text, templateId, params });
  }

  const from =
    process.env.EMAIL_FROM || '"Integrals" <no-reply@integrals.local>';
  const transport = getTransporter();

  if (!transport) {
    console.log(
      `[email:dev-fallback] No email provider configured. Would send to=${to} subject="${subject}"` +
        (text ? `\n${text}` : "")
    );
    return { delivered: false, devFallback: true };
  }

  await transport.sendMail({ from, to, subject, html, text });
  return { delivered: true, provider: "smtp" };
};
