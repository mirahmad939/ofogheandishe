# هسته شبکه انجمن — محیط توسعه جداگانه

این پوشه محصول شبکه را از Worker وب‌سایت اصلی جدا نگه می‌دارد. **فعلاً منتشر نشده و به D1 سایت متصل نیست.**

## آماده‌سازی
1. یک D1 اختصاصی/آزمایشی برای شبکه بسازید؛ از `ofogheandishe-cms` استفاده نکنید.
2. migration شماره 0001 را روی دیتابیس آزمایشی اجرا و آزمون‌های `tests/test_network_schema.py` را بگذرانید.
3. Worker را با binding نام `DB` و secret با نام `BOOTSTRAP_KEY` تنظیم کنید. کلید باید تصادفی، بلند و خارج از GitHub باشد.
4. پس از ایجاد مدیر اصلی، secret راه‌اندازی را حذف کنید.
5. پیش از هر استقرار، هزینه/سهمیه، session cookie، محدودسازی نرخ و سیاست حریم خصوصی بازبینی شود.

## API هسته فعلی
- `POST /api/network/bootstrap` — ایجاد مدیر اصلی فقط در پایگاه خالی و با کلید secret.
- `POST /api/network/login` — ورود و صدور نشست cookie امن.
- `GET /api/network/me` — بررسی نشست و نقش‌ها.
- `POST /api/network/logout` — خروج با کنترل CSRF.
- `POST /api/network/admin/invitations` — دعوت عضو (مدیر اصلی؛ توکن یک‌بارمصرف، ۴۸ ساعت).
- `POST /api/network/accept-invitation` — فعال‌سازی دعوت و تعیین رمز.
- `POST /api/network/admin/roles` — واگذاری نقش به کاربر فعال؛ مدیر اصلی.
- `GET|POST /api/network/committees` — فهرست/ایجاد کمیته با کنترل مجوز.
- `POST /api/network/committees/:id/members` — افزودن/تعیین دبیر با scope کمیته.
- `GET|POST /api/network/rooms/:id/messages` — خواندن/ارسال پیام متنی برای اعضای اتاق.

این هسته هنوز محصول کامل نیست: مدیریت اعضا/نقش‌ها، کمیته‌ها، مجوزهای scope، اتاق‌ها، پیام‌ها و نظرسنجی‌ها باید در مراحل بعد پیاده‌سازی و آزمون شوند. هرگز پیش از آزمون امنیتی روی سایت عمومی متصل نشود.
