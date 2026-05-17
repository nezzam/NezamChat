# 🚀 NezamChat - دليل التثبيت الكامل

نظام إدارة تعليقات Instagram وFacebook تلقائياً.

---

## 📋 المتطلبات

- Node.js 18+
- حساب Instagram Business أو Creator
- صفحة Facebook (Page) - ليس Profile شخصي
- تطبيق على Meta Developers

---

## ⚡ خطوة 1 - إنشاء تطبيق Meta

### 1.1 إنشاء التطبيق
1. اذهب إلى [developers.facebook.com](https://developers.facebook.com)
2. اضغط **"My Apps"** ثم **"Create App"**
3. اختر **"Business"** كنوع التطبيق
4. أدخل اسم التطبيق: `NezamChat`
5. احفظ الـ **App ID** و **App Secret**

### 1.2 إضافة المنتجات
في لوحة التطبيق:
- أضف **"Facebook Login"**
- أضف **"Webhooks"**
- أضف **"Instagram Graph API"** (إن أردت Instagram)

### 1.3 إعداد Facebook Login
في **Facebook Login → Settings**:
```
Valid OAuth Redirect URIs:
https://your-domain.com/auth/callback
```

### 1.4 إعداد Webhooks
في **Webhooks → Add Subscription**:
```
Callback URL: https://your-domain.com/webhook
Verify Token: (نفس قيمة META_WEBHOOK_VERIFY_TOKEN في .env)
Fields: feed, comments
Object: Page
```

---

## ⚙️ خطوة 2 - تثبيت المشروع

```bash
# استنساخ المشروع
cd nezamchat

# تثبيت المكتبات
npm install

# إنشاء ملف الإعدادات
cp .env.example .env
```

### تعديل ملف .env
```env
PORT=3000
SESSION_SECRET=any-long-random-string-here

META_APP_ID=1234567890          # من Meta Developer Dashboard
META_APP_SECRET=abcdef123456    # من Meta Developer Dashboard
META_WEBHOOK_VERIFY_TOKEN=my-secret-token-123   # اخترها أنت

APP_URL=https://your-domain.com  # أو ngrok URL للتطوير المحلي

DB_PATH=./data/nezamchat.db
```

---

## 🌐 خطوة 3 - تشغيل محلي مع ngrok

للتطوير المحلي، تحتاج URL عام لأن Meta تحتاج HTTPS:

```bash
# تثبيت ngrok
npm install -g ngrok

# في Terminal 1 - تشغيل السيرفر
npm start

# في Terminal 2 - تشغيل ngrok
ngrok http 3000
```

ستحصل على URL مثل: `https://abc123.ngrok.io`

**ضعه في .env:**
```env
APP_URL=https://abc123.ngrok.io
```

**وضعه في Meta Developer:**
- Redirect URI: `https://abc123.ngrok.io/auth/callback`
- Webhook URL: `https://abc123.ngrok.io/webhook`

---

## ☁️ خطوة 4 - الاستضافة الدائمة (مجاني)

### الخيار الأفضل: Railway

```bash
# تثبيت Railway CLI
npm install -g @railway/cli

# تسجيل الدخول
railway login

# إنشاء مشروع جديد
railway init

# رفع المشروع
railway up
```

ثم في Railway Dashboard أضف متغيرات البيئة من .env

### أو: Render.com
1. اربط GitHub Repository
2. اختر **Web Service**
3. Build Command: `npm install`
4. Start Command: `npm start`
5. أضف Environment Variables

---

## 🔗 خطوة 5 - ربط حساباتك

1. افتح `https://your-domain.com`
2. اضغط **"ربط حساب Instagram"** أو **"ربط صفحة Facebook"**
3. سيتم توجيهك لصفحة Meta للموافقة على الأذونات
4. بعد الموافقة، ستعود للموقع وتجد حساباتك مربوطة

---

## ⚡ خطوة 6 - إنشاء قواعد الرد الآلي

1. اذهب لـ **"الردود الآلية"**
2. اضغط **"+ إنشاء قاعدة"**
3. أدخل:
   - **الاسم**: مثل "استفسار عن السعر"
   - **الكلمات المفتاحية**: سعر، بكم، price (اضغط Enter بعد كل كلمة)
   - **نص الرد**: "يسعدنا خدمتك! تفضل راسلنا على الدايركت 📩"
4. احفظ وفعّل القاعدة

---

## 📱 الأذونات المطلوبة من Meta

| الإذن | الغرض |
|-------|-------|
| `pages_show_list` | عرض صفحاتك |
| `pages_read_engagement` | قراءة التعليقات |
| `pages_manage_engagement` | الرد على التعليقات |
| `pages_messaging` | إرسال رسائل DM |
| `instagram_basic` | بيانات حساب Instagram |
| `instagram_manage_comments` | إدارة تعليقات Instagram |
| `instagram_manage_messages` | رسائل Instagram |

---

## 🔄 كيف يعمل النظام

```
تعليق جديد على Instagram/Facebook
        ↓
Meta ترسل Webhook إلى /webhook
        ↓
NezamChat يستقبل ويحفظ التعليق
        ↓
يفحص جميع القواعد النشطة
        ↓
إذا تطابقت كلمة مفتاحية:
  ← ينتظر (delay)
  ← يرسل الرد تلقائياً
  ← يحفظ في قاعدة البيانات
        ↓
إذا لم تتطابق:
  ← يظهر في صندوق الوارد للرد اليدوي
```

---

## 🛠️ أوامر مفيدة

```bash
npm start          # تشغيل السيرفر
npm run dev        # تشغيل مع nodemon (إعادة تشغيل تلقائي)
```

---

## ❓ حل المشاكل الشائعة

**المشكلة: "No pages found"**
- تأكد أن لديك صفحة Facebook (ليس Profile شخصي)
- تأكد أنك أعطيت صلاحية "pages_show_list"

**المشكلة: Webhook لا يعمل**
- تأكد أن APP_URL صحيح ويعمل
- تأكد أن VERIFY_TOKEN في .env نفسه في Meta Dashboard
- تأكد أنك فعّلت Subscription في Meta للصفحة

**المشكلة: لا تصل التعليقات**
- تأكد أن الحساب مربوط (في صفحة الحسابات)
- اضغط "مزامنة" لسحب التعليقات يدوياً
- تحقق من لوج السيرفر للأخطاء

**Instagram لا يظهر**
- يجب أن يكون الحساب Business أو Creator
- يجب ربطه بصفحة Facebook أولاً
