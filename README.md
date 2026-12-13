# Negina Zufarova — G'oyalar banki

Har kungi fikrlar uchun alohida, yopiq platforma. Bo'limlari: Barter, G'oyalar, Target, Ssenariy, Karusel, Sotuv va Shaxsiy brend. Bo'limlarni ega o'zi qo'sha va o'zgartira oladi.
Kadr Sotuv CRM bilan hech qanday bog'liqligi yo'q: bazasi, sayti va loginlari alohida.

## Kim nima qila oladi

| | Ega (owner) | A'zo (member) |
|---|---|---|
| G'oyalarni ko'rish, qo'shish, tahrirlash | ✅ | ✅ |
| G'oyani o'chirish | har qandayini | faqat o'zinikini |
| Bo'limlarni sozlash | ✅ | — |
| Jamoaga odam qo'shish yoki olib tashlash | ✅ | — |

Ro'yxatda yo'q email bilan kirgan odamga "Ruxsat yo'q" chiqadi va u hech narsa ko'rmaydi (bu baza darajasidagi RLS himoyasi).

## Ishga tushirish (bir marta, ~15 daqiqa)

1. **Supabase loyiha.** supabase.com da yangi bepul loyiha oching, masalan `negina-goyalar` nomi bilan.
2. **Baza.** SQL Editor'da `supabase/schema.sql` ni to'liq ishga tushiring. Oxirgi qatordagi izohni oching, unga Neginaning (yoki o'zingizning) haqiqiy emailingizni yozing va o'sha qatorni ham ishga tushiring. Shu email **ega** bo'ladi.

   *Mavjud baza uchun yangilanish:* bir nechta havola va eslatma (002) — SQL Editor'da `supabase/002_links_notes.sql` ni ishga tushiring (qayta ishga tushirsa ham xavfsiz). Saytni push qilishdan **oldin** bajarilishi kerak.

   *Jamoa imkoniyatlari (003):* mas'ul, muddat, teglar, izohlar, faoliyat tarixi, rasmlar va Telegram bildirishnomasi — 002 dan keyin `supabase/003_team_features.sql` ni ishga tushiring (qayta ishga tushirsa ham xavfsiz). Bu ham saytni push qilishdan **oldin** bajarilishi kerak.

   *Telegram bildirishnoma (ixtiyoriy):* @BotFather'da bot yarating, botni jamoa guruhiga qo'shing, guruhning `chat_id` sini oling (masalan, guruhga xabar yozib, `https://api.telegram.org/bot<TOKEN>/getUpdates` dan). Keyin SQL Editor'da:
   ```sql
   insert into app.tg_config(bot_token, chat_id, site_url)
   values ('<BOT_TOKEN>', '<CHAT_ID>', 'https://dilshodkhamraev1313.github.io/negina-goyalar/');
   ```
   Token faqat bazada turadi, saytga chiqmaydi. Yangi g'oya qo'shilganda guruhga xabar keladi.
3. **Auth sozlamalari** (Authentication → Sign In / Providers → Email):
   - **Confirm email = ON** qoldiring. Aks holda boshqa birov taklif qilingan email bilan undan oldin ro'yxatdan o'tib olishi mumkin.
   - URL Configuration → **Site URL** ga sayt manzilini yozing (4-qadamdan keyin).
4. **Sayt.** GitHub'da yangi repo oching, masalan `negina-goyalar`, va shu papkani push qiling. Keyin Settings → Pages → Source: `main`, papka `/docs`.
5. **Kalitlar.** `docs/config.js` ga Project URL va **anon public** kalitni yozing (Settings → API). Anon kalit ochiq bo'lishi uchun mo'ljallangan, himoyani RLS qiladi. `service_role` kalitni hech qachon yozmang.
6. **Birinchi kirish.** Saytda «Birinchi marta? Parol o'rnatish» ni bosing, ega emailini kiriting, parol qo'ying va emailga kelgan havolani tasdiqlang.
7. **Jamoa.** Ega «Jamoa» tugmasi orqali email qo'shadi. Qo'shilgan odam xuddi 6-qadamdagidek o'z parolini o'zi qo'yadi.

## Lokal sinov (dasturchi uchun)

Lokal Postgres (55432) va `goyalar` bazasi kerak: `dev/local_stubs.sql`, keyin `supabase/schema.sql`.
Server buyrug'i: `deno run -A dev/shim.ts`, manzil http://localhost:8788. Bu shim lokal `config.js` ni o'zi beradi va email tasdig'ini so'ramaydi.
