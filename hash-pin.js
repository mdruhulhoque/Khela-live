// অ্যাডমিন পিনের SHA-256 হ্যাশ বানানোর ছোট টুল।
// পিনটি কোথাও সেভ করা হয় না — শুধু হ্যাশটি স্ক্রিনে দেখানো হয়।
// ব্যবহার: npm run hash-pin   (তারপর পিন টাইপ করে Enter চাপুন)
const crypto = require('crypto');
const readline = require('readline');

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
rl.question('আপনার ৪ সংখ্যার অ্যাডমিন পিনটি টাইপ করুন (স্ক্রিনে দেখা যাবে, তবু কেউ পাশে থাকলে খেয়াল রাখুন): ', (pin) => {
  const p = String(pin || '').trim();
  if (!/^\d{4}$/.test(p)) {
    console.error('পিনটি ঠিক ৪ সংখ্যার হতে হবে।');
    process.exit(1);
  }
  const hash = crypto.createHash('sha256').update(p).digest('hex');
  console.log('\nএই হ্যাশটি আপনার .env ফাইলের ADMIN_PIN_HASH-এ বসান:');
  console.log(hash);
  console.log('\nসতর্কতা: পিনের সংখ্যাটি কাউকে বলবেন না, কোথাও লিখে রাখবেন না।');
  rl.close();
});
