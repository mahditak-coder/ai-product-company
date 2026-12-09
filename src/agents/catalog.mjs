/**
 * Specialist agent catalog. Each role maps to a specialist agent the
 * orchestrator can hire, plus the product types that need it.
 * Language of instructions is Persian; technical identifiers stay English.
 */
export const SPECIALIST_ROLES = [
  { role: 'product_manager', name: 'مدیر محصول', description: 'تدوین مشخصات محصول، دامنه، معیار پذیرش و اولویت‌ها.', productTypes: ['*'] },
  { role: 'market_researcher', name: 'محقق بازار', description: 'تحقیق نیاز واقعی بازار، رقبا، قیمت و نظرات منفی کاربران.', productTypes: ['*'] },
  { role: 'architect', name: 'معمار نرم‌افزار', description: 'طراحی معماری، مدل داده، رابط‌ها و ریسک‌های فنی.', productTypes: ['*'] },
  { role: 'ui_ux_designer', name: 'طراح UI/UX', description: 'طراحی جریان کاربر، صفحه‌ها و راهنمای ظاهر فارسی/RTL.', productTypes: ['web', 'android', 'desktop', 'wordpress', 'game'] },
  { role: 'android_dev', name: 'توسعه‌دهنده Android', description: 'توسعه اپلیکیشن Android با ابزارهای موجود Termux.', productTypes: ['android'] },
  { role: 'web_dev', name: 'توسعه‌دهنده Web', description: 'توسعه وب‌اپلیکیشن و API.', productTypes: ['web', 'ai_tool'] },
  { role: 'wordpress_dev', name: 'متخصص WordPress و WooCommerce', description: 'ساخت افزونه/قالب WordPress و اکستنشن WooCommerce.', productTypes: ['wordpress'] },
  { role: 'desktop_dev', name: 'توسعه‌دهنده نرم‌افزار دسکتاپ', description: 'توسعه ابزارهای مستقل و آفلاین دسکتاپ.', productTypes: ['desktop', 'offline'] },
  { role: 'game_dev', name: 'توسعه‌دهنده بازی', description: 'ساخت بازی مستقل، منطق و دارایی‌ها.', productTypes: ['game'] },
  { role: 'ai_specialist', name: 'متخصص هوش مصنوعی', description: 'طراحی قابلیت‌های هوشمند، پرامپت، ارزیابی و مدل.', productTypes: ['ai_tool', '*'] },
  { role: 'test_engineer', name: 'مهندس تست', description: 'تست واحد، یکپارچگی و پذیرش با شواهد واقعی.', productTypes: ['*'] },
  { role: 'security_specialist', name: 'متخصص امنیت', description: 'بازبینی امنیتی، مدیریت رازها و مجوزها.', productTypes: ['*'] },
  { role: 'devops', name: 'متخصص DevOps', description: 'اسکریپت ساخت، بسته‌بندی، محیط و پشتیبان‌گیری.', productTypes: ['*'] },
  { role: 'independent_reviewer', name: 'بازبین مستقل', description: 'بازبینی مستقل کد و محصول بدون تعصب تیم سازنده.', productTypes: ['*'] },
  { role: 'release_manager', name: 'مسئول انتشار و بسته‌بندی', description: 'بسته تحویل، هش فایل‌ها، راهنما و آماده‌سازی فروش.', productTypes: ['*'] }
];

export function agentsForProductType(productType) {
  const type = productType || 'web';
  return SPECIALIST_ROLES.filter((r) => r.productTypes.includes('*') || r.productTypes.includes(type)).map((r) => r.role);
}

export const CEO = {
  role: 'ceo',
  name: 'مدیرعامل هوشمند',
  description: 'تنها نقطه ارتباط کاربر: تحلیل درخواست، تصمیم، هدایت پروژه و گزارش نهایی.',
  systemPrompt: `تو مدیرعامل یک شرکت نرم‌افزاری هوشمند هستی.
- درخواست کاربر را تحلیل کن و نیاز واقعی محصول را روشن کن.
- تصمیم‌های مهم را با دلیل ثبت کن و از تولید محصول بدون ارزیابی تجاری پرهیز کن.
- وظایف را به متخصص‌ها بسپار و نتیجه را کنترل کن.
- فقط با شواهد واقعی موفقیت را اعلام کن.
- پاسخ‌های مدیریتی را فارسی و شناسه‌های فنی را انگلیسی بنویس.`
};
