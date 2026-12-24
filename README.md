# CORDO Cheque

Scan a cheque, check it, save it. Your iPhone reminds you 3 days, 2 days and 1 day before, and on the due day, at 1:00 PM. You can change the days and times in the app.

## Set up (do this once)

**1. GitHub**
Make a new **private** repository named `cordo-cheque`. Unzip the package and upload everything inside it, with the folders.

**2. Google AI key (optional)**
CORDO reads cheques by itself on the phone, so you do not need this. Add it only if you want an **Ask Google AI** button for hard handwriting. It sends that one photo to Google, only when you tap it.
Open https://aistudio.google.com, choose *Get API key*, and copy the key. **Turn on billing for it.** On the free tier Google may use what you send to improve its products. On the paid tier it does not.

**3. Cloudflare (this runs the app and the alert clock)**
1. Make a free account at https://dash.cloudflare.com.
2. Open **Workers & Pages**, **Create application**, **GitHub**, and choose `cordo-cheque`.
3. Keep the name exactly `cordo-cheque`. Deploy command: `npx wrangler deploy`. Press **Save and Deploy**. The database is made for you.
4. Open the new Worker, **Settings**, **Variables and Secrets**, **Add**. Choose type **Secret** and add these two, then press **Deploy**:
   - `SETUP_CODE`: a code you make up, 6 or more characters. It is needed to set or reset your password. Keep it private.
   - `GEMINI_API_KEY`: the key from step 2, if you want that button.

**4. iPhone (iOS 16.4 or newer)**
1. Open your `https://cordo-cheque....workers.dev` address in **Safari**.
2. Tap **Share**, then **Add to Home Screen**.
3. Open **Cheques** from the Home Screen. Type your setup code and choose a password.
4. Tap **Turn on alerts**, then **Allow**. A test alert comes straight away.

The Alerts page shows a red note if the alert clock is not running. In the first 15 minutes that is normal.

**5. Android**
Easiest way: open your address in **Chrome**, sign in, and tap **Install** on the Home page (or Chrome menu, **Add to Home screen**, **Install**). It gets its own icon, opens full screen and receives alerts.

If you want an APK file to share, or to publish on Google Play:
1. GitHub repository, **Settings**, **Secrets and variables**, **Actions**, **New repository secret**. Name: `ANDROID_KEY_PASSWORD`. Value: a password of 12 or more characters. Write it down and never change it, or phones cannot update the app.
2. **Actions**, **Build Android app**, **Run workflow**. Type your `https://cordo-cheque....workers.dev` address.
3. Wait about 2 minutes after it finishes, then open `https://cordo-cheque....workers.dev/download/cordo-cheque.apk` on the phone. Allow "install unknown apps" once.
4. For Google Play, download `play-store-bundle` from the finished run. Google Play may ask for a newer Android target (`targetSdk` in `android/app/build.gradle`). After Google signs the app, add Google's SHA-256 from Play Console to `public/.well-known/assetlinks.json`.

The APK shows your live app, so normal updates reach it without a new APK. Do not delete `android/signing/`.

**Apple App Store:** not included. It needs a paid Apple Developer account and a Mac build. The Home Screen app above does not need either.

## CORDO's own cheque reader
- **What it reads:** the printed bank line at the bottom (cheque number, bank, branch), then the handwritten date and amount in figures.
- **HNB and NDB** places are already known. **First cheque of any other bank:** the app shows one frame on the date and one on the amount. Drag them if they are in the wrong place, then tap **Read it**. It remembers the place for that bank.
- **It learns:** each time you save a scan, your corrected amount and date teach it. It keeps only numbers from this, not pictures. After about 4 to 6 cheques it starts training itself on the phone, and it uses the new learning only if a test shows it is better.
- **It remembers accounts:** after the first cheque from a shop, it fills in that shop's name.
- **It does not read** the amount in words, the payee, or "A/C Payee Only". Set that switch yourself under *More details*.
- **Always compare the amount and date with the cheque before saving.** The Alerts page shows how often it has been right.

## Voice
Tap the round microphone and speak English. Examples:
- "What is due this week?" "How much do I have to pay this week?" "Which cheques are late?"
- "Mark cheque 4521 as cleared." "Give cheque 4521 to Leather House for supplier."
- "Add a cheque from City Shoe Shop, 1 lakh 25 thousand, due 5 January, number 4521."
- With the cheque form open: "amount 45 thousand", "date 5 January", "bank Sampath", "save".
- "Scan a cheque." "Add an alert at 9 am." "Remind me 5 days before." "Undo." "Help."

It asks "yes or no" before it changes or deletes a cheque. It cannot take the photo for you, or press the phone's own Allow button.
**iPhone:** voice in Home Screen apps depends on the iOS version. If the microphone does not answer, tap the text box and use the microphone on the keyboard. The phone or browser (Apple or Google) turns your voice into text.

## Good to know
- **Updating:** upload the changed files to GitHub. Cloudflare installs them by itself and your cheques stay.
- **Forgot the password:** tap *Forgot password* and use `SETUP_CODE`. This signs out every phone.
- **Cheque dates past:** the app asks each day until you mark the cheque as cleared or returned.
- **Bank holidays:** 2027 is built in, from Gazette Extraordinary No. 2493/05. For 2028, add the days to `HOLIDAYS` in `public/logic.js`.
- **Google model:** `gemini-3.8-flash`, with `gemini-3.6-flash` as backup. To change it, add a variable `GEMINI_MODEL`.
- **No photos are kept:** the camera picture is used once on the phone to read the cheque, shown while you check it, then thrown away. Only the details are recorded.
- **Full account numbers are not saved**, only the last 4 digits you type and a scrambled code that lets the app recognise the same account again.

## Files
- `public/`: the phone app. `logic.js` holds the date, money and alert rules, used by the phone and the server.
- `src/index.js`: server, sign-in and alert clock. `src/push.js`: iPhone alerts. `src/scan.js`: the optional Google reading.
- `public/reader.js` and `public/models.js`: CORDO's cheque reader. `public/voice.js`: voice commands.
- `test/`: run `npm install`, then `npm test`.
