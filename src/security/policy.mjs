const DENY = [
  { re: /\brm\s+(-[a-z]*[rf][a-z]*\s+)+(\/|\*|~|\$HOME)(\s|$)/i, reason: 'حذف بازگشتی مسیر حساس' },
  { re: /:\(\)\s*\{\s*:\|:&\s*\};:/, reason: 'fork bomb' },
  { re: /\bmkfs(\.\w+)?\b/, reason: 'قالب‌بندی دیسک' },
  { re: /\bdd\b[^\n]*\bof=\/dev\//, reason: 'نوشتن مستقیم روی دیسک' },
  { re: /\b(shutdown|reboot|poweroff)\b/, reason: 'خاموش کردن سیستم' },
  { re: />\s*\/dev\/(sd|mmcblk|block)/, reason: 'نوشتن روی دستگاه بلوکی' },
  { re: /\bchmod\s+-R\s+777\s+\/(\s|$)/, reason: 'تغییر مجوز ریشه سیستم' },
  { re: /curl[^|\n]*\|\s*(ba)?sh/, reason: 'اجرای اسکریپت دانلودی بدون بازبینی' },
  { re: /\bgit\s+push\b/, reason: 'push نیازمند تأیید انسان است', approval: 'git_push' },
  { re: /\b(npm|pnpm|yarn)\s+publish\b/, reason: 'انتشار نیازمند تأیید انسان است', approval: 'publish' },
  { re: /\bgh\s+release\s+create\b/, reason: 'انتشار عمومی نیازمند تأیید است', approval: 'publish' }
];

/**
 * Decides whether a shell command may run.
 * Returns { decision: 'allow' | 'deny' | 'approval', reason, approval? }
 */
export function checkCommand(command) {
  const cmd = String(command || '').trim();
  if (!cmd) return { decision: 'deny', reason: 'دستور خالی است' };
  for (const rule of DENY) {
    if (rule.re.test(cmd)) {
      return rule.approval
        ? { decision: 'approval', reason: rule.reason, approval: rule.approval }
        : { decision: 'deny', reason: rule.reason };
    }
  }
  return { decision: 'allow', reason: 'مجاز' };
}
