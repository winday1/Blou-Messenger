import nodemailer from 'nodemailer';

export function hasBackendEmailTransport(): boolean {
  const hasResend = Boolean(process.env.RESEND_API_KEY?.trim());
  const hasSmtp = Boolean(
    process.env.SMTP_HOST?.trim() &&
      process.env.SMTP_USER?.trim() &&
      process.env.SMTP_PASS?.trim()
  );
  return hasResend || hasSmtp;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildOtpHtml(code: string, firstName?: string): string {
  const safeName = firstName?.trim() ? escapeHtml(firstName.trim()) : '';
  const greeting = safeName ? `Bonjour ${safeName},` : 'Bonjour,';
  return `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 460px; margin: 0 auto; padding: 32px 24px; background: #ffffff; color: #080808;">
      <div style="font-size: 24px; font-weight: 700; letter-spacing: -0.02em; margin-bottom: 24px;">BLOU</div>
      <p style="font-size: 15px; line-height: 1.5; margin: 0 0 12px 0;">${greeting}</p>
      <p style="font-size: 15px; line-height: 1.5; color: #444444; margin: 0 0 24px 0;">
        Voici ton code de vérification à ${code.length} chiffres pour finaliser ton inscription sur BLOU :
      </p>
      <div style="background: #F5F5F5; border: 1px solid #EAEAEA; border-radius: 12px; padding: 20px; text-align: center; margin-bottom: 24px;">
        <span style="font-family: 'SFMono-Regular', Consolas, monospace; font-size: 32px; font-weight: 700; letter-spacing: 0.3em; color: #080808;">${code}</span>
      </div>
      <p style="font-size: 13px; line-height: 1.5; color: #8A8A8A; margin: 0;">
        Ce code est valable quelques minutes. Si tu n'es pas à l'origine de cette demande, ignore simplement cet email.
      </p>
    </div>
  `.trim();
}

export async function sendBlouOtpEmail(params: {
  to: string;
  code: string;
  firstName?: string;
}): Promise<void> {
  const { to, code, firstName } = params;
  const cleanTo = to.trim().toLowerCase();
  const subject = `${code} — Code de vérification BLOU`;
  const text = `Ton code de vérification BLOU à ${code.length} chiffres est : ${code}`;
  const html = buildOtpHtml(code, firstName);

  const resendKey = process.env.RESEND_API_KEY?.trim();
  const smtpHost = process.env.SMTP_HOST?.trim();
  const smtpUser = process.env.SMTP_USER?.trim();
  const rawSmtpPass = process.env.SMTP_PASS?.trim();
  const smtpPass =
    rawSmtpPass && smtpHost?.toLowerCase().includes('gmail')
      ? rawSmtpPass.replace(/\s+/g, '')
      : rawSmtpPass;
  const smtpPort = Number(process.env.SMTP_PORT || 587);
  const rawFrom =
    process.env.SMTP_FROM?.trim() ||
    (smtpUser && smtpUser.includes('@') ? smtpUser : 'onboarding@resend.dev');
  const fromHeader = rawFrom.includes('<') ? rawFrom : `BLOU <${rawFrom}>`;

  if (smtpHost && smtpUser && smtpPass) {
    const transporter = nodemailer.createTransport({
      host: smtpHost,
      port: smtpPort,
      secure: smtpPort === 465,
      auth: {
        user: smtpUser,
        pass: smtpPass,
      },
    });

    try {
      await transporter.sendMail({
        from: fromHeader,
        to: cleanTo,
        subject,
        text,
        html,
      });
    } catch (err: any) {
      if (err?.code === 'EAUTH' || err?.responseCode === 535) {
        throw new Error(
          'Authentification Gmail SMTP refusée (erreur 535). Vérifie que SMTP_USER et le mot de passe d’application Google (SMTP_PASS) correspondent au même compte Gmail avec la validation en deux étapes activée.'
        );
      }
      throw new Error('Échec de l’envoi de l’email via le serveur SMTP configuré.');
    }
    return;
  }

  if (resendKey) {
    const resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromHeader,
        to: [cleanTo],
        subject,
        text,
        html,
      }),
    });
    if (!resp.ok) {
      const errBody = await resp.text();
      throw new Error(`Échec d'envoi Resend (${resp.status}): ${errBody}`);
    }
    return;
  }

  throw new Error('Aucun serveur SMTP ou RESEND_API_KEY configuré sur le serveur.');
}
