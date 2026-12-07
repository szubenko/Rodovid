# Фонотека: Cloudflare Pages, Access і R2

## Поточний стан

Серверна частина підготовлена, але R2 ще не створено або не перевірено, а
мелодію не завантажено. Поки перенесення не завершене, програвач використовує
наявний OGG з `Data/assets/audio/music/`; він усе ще потрапляє до статичної
збірки. За рішенням власника три записи «Гаваль С.І.» та «Мама» зберігаються
в `Data/assets/audio/family/` і включаються до статичної збірки, а не до R2.
Їхні прямі URL захищаються налаштуванням доступу до сайту; перевірте захист
усіх production і preview адрес до розгортання.
Нове production-розгортання потребує окремого підтвердження власника.

Pages Function `functions/api/audio/[id].js` викликає спільну реалізацію
`cloudflare/audio.mjs`. Вона приймає тільки ID з `src/audio/catalog.json`,
перевіряє підпис Access JWT та issuer, audience і час дії, віддає потік R2
із приватним кешуванням і підтримкою одного діапазону байтів. За відсутності
або помилки налаштувань Access маршрут закритий.

## Доступ

1. У Cloudflare Zero Trust налаштуйте Access для **кожної** адреси сайту,
   включно з production, `pages.dev`, preview і будь-якими іншими доменами,
   або вимкніть зайві адреси. Налаштуйте одноразовий код на email та політику
   Allow із конкретними дозволеними адресами. Перевірте, що політика охоплює
   усі шляхи, включно з `/api/audio/*`, JSON, фотографіями й сканами.
2. У налаштуваннях Pages додайте змінні `ACCESS_TEAM_DOMAIN` (наприклад,
   `family.cloudflareaccess.com`, без `https://`) та `ACCESS_AUDIENCE`
   (Application Audience Tag відповідного Access-застосунку).
   Для preview використовуйте відповідні змінні й Access-політику;
   різні AUD потребують окремої конфігурації відповідного середовища.
3. Перевірте у приватному вікні та запитами без cookies, що всі адреси й
   прямі URL захищені. Перевірте вхід, вихід і закінчення сесії. Сам факт
   конфігурації Function не захищає решту статичних файлів.

Cloudflare описує [перевірку Access JWT](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/)
та [прив’язки Pages Functions](https://developers.cloudflare.com/pages/functions/bindings/).

## Приватний R2

Після перевірки наявних bucket і доступів можна створити приватний bucket:

```powershell
npx wrangler r2 bucket list
npx wrangler r2 bucket create rodovid-private-audio
```

Не вмикайте публічний доступ чи `r2.dev`. У Pages → Settings → Bindings
додайте R2 bucket binding `AUDIO_BUCKET`, окремо перевіривши production та
preview. Приклад повного Wrangler-файлу наведено в
`cloudflare/wrangler.example.jsonc`; не підміняйте ним наявну конфігурацію
без звірки всіх налаштувань проєкту. Файл у корені проєкту стає джерелом
конфігурації Pages; якщо переносите приклад у корінь, змініть
`pages_build_output_dir` на `dist`.

Оригінальний OGG не перезаписуйте. Наприклад, за наявності ffmpeg:

```powershell
ffmpeg -i 'Data/assets/audio/music/Rodovid_Bandura_Seamless_Loop.ogg' -codec:a libmp3lame -q:a 2 'tmp/family-theme.mp3'
npx wrangler r2 object put 'rodovid-private-audio/audio/background/family-theme.mp3' --file 'tmp/family-theme.mp3' --content-type 'audio/mpeg' --remote
```

Перед запуском перевірте bucket, шлях, активний обліковий запис і файл.
Для нового запису підготуйте MP3, додайте його у приватний bucket і додайте
об'єкт до `src/audio/catalog.json`: унікальний `id`, назва, категорія
`background` або `family`, тип, джерело, `objectKey`, тривалість у
секундах, опис та порядок. Заповнюйте тривалість, щоб вона відображалася
ще до вибору запису. Додавання потребує нової збірки та
публікації метаданих і Function, але не зміни програмного коду.

## Завершення перенесення та перевірка

Після завантаження й перевірки MP3 ще потрібно переключити поточну мелодію
з локального шляху на `/api/audio/family-theme`, прибрати аудіо з набору
статичних ресурсів і перевірити валідність даних та збірки. Оригінал
зберегти поза збіркою; не видаляти, доки немає перевіреної копії.
Локальний Vite не запускає Pages Functions. Для локального тестування Function
можна використовувати `npx wrangler pages dev dist` із локальним R2 binding
і тестовими Access-змінними; перевірка JWT потребує справжнього токена Access.
Без нього маршрут має повертати 401. Не вимикайте перевірку в production.

До підтвердженого production deployment перевірте в захищеному середовищі
відтворення й перемотування, GET/HEAD, 200/206/304/404/416, відсутність
доступу без авторизації, завершення сесії, а також відсутність аудіофайлів
у виході збірки. Окремо перевірте desktop, mobile та внутрішню навігацію.
