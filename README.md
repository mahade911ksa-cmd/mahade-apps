# Mahade Apps

Mahade-এর Android অ্যাপগুলোর অটো-আপডেটের জায়গা।

## নতুন সংস্করণ তোলার নিয়ম
1. নতুন APK বানাও (versionCode আগের চেয়ে বাড়াতে হবে)।
2. APK-কে base64 করে `apks/<নাম>.apk.b64` ফাইলে রাখো: `base64 -w 76 app.apk > apks/app.apk.b64`
3. `updates.json`-এ ওই অ্যাপের `versionCode` ও `versionName` হালনাগাদ করো।
4. দুটো ফাইলই main ব্রাঞ্চে পুশ করো। অ্যাপ খুললেই নতুন আপডেটের খবর পাবে; শেষ ইন্সটল চাপ ব্যবহারকারীকেই দিতে হয় (Android-এর নিয়ম)।

এখানে কোনো গোপন তথ্য রাখা হয় না — শুধু APK (base64) আর updates.json।
