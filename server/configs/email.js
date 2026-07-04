import nodemailer from "nodemailer";

// Email abstraction layer. Any SMTP-capable provider works (Resend, Brevo,
// Mailtrap, Gmail app passwords, ...) via env config:
//   SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, EMAIL_FROM
// When SMTP is not configured (local dev), emails are logged to the console
// instead of failing, so auth flows remain fully testable offline.

let transporter = null;

const isConfigured = () => Boolean(process.env.SMTP_HOST && process.env.SMTP_USER);

const getTransporter = () => {
  if (!transporter && isConfigured()) {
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

export const sendEmail = async ({ to, subject, html, text }) => {
  const from =
    process.env.EMAIL_FROM || '"Integrals" <no-reply@integrals.local>';
  const transport = getTransporter();

  if (!transport) {
    console.log(
      `[email:dev-fallback] SMTP not configured. Would send to=${to} subject="${subject}"` +
        (text ? `\n${text}` : "")
    );
    return { delivered: false, devFallback: true };
  }

  await transport.sendMail({ from, to, subject, html, text });
  return { delivered: true };
};
