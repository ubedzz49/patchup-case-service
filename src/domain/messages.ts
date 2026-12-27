// family-facing words (SMS, WhatsApp, the owner's in-app notifications) in the case's language.
// A case runs in the language the person who registered it was using the app in; anything else
// falls back to English. Experts and the admin team always get English.

export const SITE_LANGUAGES = ["en", "hi", "ur", "ta", "te", "ml"] as const;
export type SiteLang = (typeof SITE_LANGUAGES)[number];
export const siteLang = (l?: string | null): SiteLang => ((SITE_LANGUAGES as readonly string[]).includes(l ?? "") ? (l as SiteLang) : "en");

type Text = Record<SiteLang, string>;

const T = {
  invite_party: {
    en: "Patch Up: {owner} has asked for a calm, guided conversation with you, with a trained expert present. See the details: {link}",
    hi: "Patch Up: {owner} आपसे एक शांत, सधी हुई बातचीत करना चाहते हैं, जिसमें एक प्रशिक्षित विशेषज्ञ साथ होंगे। पूरी जानकारी यहाँ देखें: {link}",
    ur: "Patch Up: {owner} آپ سے ایک پُرسکون، رہنمائی والی بات چیت کرنا چاہتے ہیں، جس میں ایک تربیت یافتہ ماہر موجود ہوں گے۔ تفصیل یہاں دیکھیں: {link}",
    ta: "Patch Up: {owner} உங்களுடன் அமைதியான, வழிநடத்தப்பட்ட ஒரு உரையாடலை விரும்புகிறார். பயிற்சி பெற்ற நிபுணர் உடனிருப்பார். விவரங்கள்: {link}",
    te: "Patch Up: {owner} మీతో ప్రశాంతంగా, మార్గదర్శకత్వంతో మాట్లాడాలని కోరుకుంటున్నారు. శిక్షణ పొందిన నిపుణులు తోడుంటారు. వివరాలు: {link}",
    ml: "Patch Up: {owner} നിങ്ങളുമായി ശാന്തമായ, മാർഗനിർദേശമുള്ള ഒരു സംഭാഷണം ആഗ്രഹിക്കുന്നു. പരിശീലനം ലഭിച്ച ഒരു വിദഗ്ധൻ ഒപ്പമുണ്ടാകും. വിവരങ്ങൾ: {link}",
  },
  sitting_scheduled: {
    en: "Patch Up · {case}: \"{label}\" is on {when}. Join from here: {link}",
    hi: "Patch Up · {case}: \"{label}\" {when} को है। यहाँ से जुड़ें: {link}",
    ur: "Patch Up · {case}: \"{label}\" {when} کو ہے۔ یہاں سے شامل ہوں: {link}",
    ta: "Patch Up · {case}: \"{label}\" {when} அன்று. இங்கிருந்து இணையுங்கள்: {link}",
    te: "Patch Up · {case}: \"{label}\" {when}న ఉంది. ఇక్కడ నుంచి చేరండి: {link}",
    ml: "Patch Up · {case}: \"{label}\" {when}ന് ആണ്. ഇവിടെ നിന്ന് ചേരുക: {link}",
  },
  mediator_sitting: {
    en: "Patch Up · {case}: \"{label}\" is on {when}. You're invited as the mediator. Join here: {link}",
    hi: "Patch Up · {case}: \"{label}\" {when} को है। आप मध्यस्थ के रूप में आमंत्रित हैं। यहाँ से जुड़ें: {link}",
    ur: "Patch Up · {case}: \"{label}\" {when} کو ہے۔ آپ ثالث کے طور پر مدعو ہیں۔ یہاں سے شامل ہوں: {link}",
    ta: "Patch Up · {case}: \"{label}\" {when} அன்று. நீங்கள் மத்தியஸ்தராக அழைக்கப்பட்டுள்ளீர்கள். இங்கே இணையுங்கள்: {link}",
    te: "Patch Up · {case}: \"{label}\" {when}న ఉంది. మీరు మధ్యవర్తిగా ఆహ్వానించబడ్డారు. ఇక్కడ చేరండి: {link}",
    ml: "Patch Up · {case}: \"{label}\" {when}ന് ആണ്. മധ്യസ്ഥനായി നിങ്ങളെ ക്ഷണിക്കുന്നു. ഇവിടെ ചേരുക: {link}",
  },
  homework: {
    en: "Patch Up · {case}: {name} suggested a small step for you before the next sitting: “{body}”. See it here: {link}",
    hi: "Patch Up · {case}: {name} ने अगली बैठक से पहले आपके लिए एक छोटा कदम सुझाया है: “{body}”। यहाँ देखें: {link}",
    ur: "Patch Up · {case}: {name} نے اگلی نشست سے پہلے آپ کے لیے ایک چھوٹا قدم تجویز کیا ہے: “{body}”۔ یہاں دیکھیں: {link}",
    ta: "Patch Up · {case}: அடுத்த அமர்வுக்கு முன் {name} உங்களுக்கு ஒரு சிறிய படியைப் பரிந்துரைத்துள்ளார்: “{body}”. இங்கே பாருங்கள்: {link}",
    te: "Patch Up · {case}: తదుపరి సమావేశానికి ముందు {name} మీకు ఒక చిన్న అడుగు సూచించారు: “{body}”. ఇక్కడ చూడండి: {link}",
    ml: "Patch Up · {case}: അടുത്ത സിറ്റിങ്ങിന് മുമ്പ് {name} നിങ്ങൾക്കായി ഒരു ചെറിയ ചുവട് നിർദേശിച്ചു: “{body}”. ഇവിടെ കാണുക: {link}",
  },
  understanding: {
    en: "Patch Up · {case}: your panel wrote down what you have understood together. Please read it and acknowledge it: {link}",
    hi: "Patch Up · {case}: आपके पैनल ने लिखा है कि आप सबने साथ मिलकर क्या समझा। कृपया पढ़कर स्वीकार करें: {link}",
    ur: "Patch Up · {case}: آپ کے پینل نے لکھا ہے کہ آپ سب نے مل کر کیا سمجھا۔ براہِ کرم پڑھ کر تصدیق کریں: {link}",
    ta: "Patch Up · {case}: நீங்கள் ஒன்றாகப் புரிந்துகொண்டதை உங்கள் குழு எழுதியுள்ளது. படித்து ஏற்றுக்கொள்ளுங்கள்: {link}",
    te: "Patch Up · {case}: మీరంతా కలిసి అర్థం చేసుకున్నదాన్ని మీ ప్యానెల్ రాసింది. దయచేసి చదివి అంగీకరించండి: {link}",
    ml: "Patch Up · {case}: നിങ്ങൾ ഒരുമിച്ച് മനസ്സിലാക്കിയത് നിങ്ങളുടെ പാനൽ എഴുതിവെച്ചു. വായിച്ച് അംഗീകരിക്കുക: {link}",
  },
  mediator_added: {
    en: "Patch Up: {owner} has asked you, {first}, to sit in as a trusted mediator in their family's sittings. You'll get a message before each one. Details: {link}",
    hi: "Patch Up: {first} जी, {owner} चाहते हैं कि आप उनके परिवार की बैठकों में एक भरोसेमंद मध्यस्थ के रूप में बैठें। हर बैठक से पहले आपको संदेश मिलेगा। जानकारी: {link}",
    ur: "Patch Up: {first} صاحب، {owner} چاہتے ہیں کہ آپ ان کے خاندان کی نشستوں میں ایک قابلِ اعتماد ثالث کے طور پر بیٹھیں۔ ہر نشست سے پہلے آپ کو پیغام ملے گا۔ تفصیل: {link}",
    ta: "Patch Up: {first}, {owner} தங்கள் குடும்ப அமர்வுகளில் நம்பகமான மத்தியஸ்தராக நீங்கள் கலந்துகொள்ள வேண்டுகிறார். ஒவ்வொரு அமர்வுக்கும் முன் செய்தி வரும். விவரங்கள்: {link}",
    te: "Patch Up: {first} గారూ, {owner} తమ కుటుంబ సమావేశాల్లో నమ్మకమైన మధ్యవర్తిగా మీరు కూర్చోవాలని కోరుతున్నారు. ప్రతి సమావేశానికి ముందు సందేశం వస్తుంది. వివరాలు: {link}",
    ml: "Patch Up: {first}, {owner} അവരുടെ കുടുംബ സിറ്റിങ്ങുകളിൽ വിശ്വസ്ത മധ്യസ്ഥനായി നിങ്ങൾ ഇരിക്കണമെന്ന് ആഗ്രഹിക്കുന്നു. ഓരോന്നിനും മുമ്പ് സന്ദേശം ലഭിക്കും. വിവരങ്ങൾ: {link}",
  },
  sitting_moved: {
    en: "Patch Up · {case}: \"{label}\" on {when} is being moved. We'll message you the new time.",
    hi: "Patch Up · {case}: {when} वाली \"{label}\" का समय बदला जा रहा है। नया समय हम आपको भेजेंगे।",
    ur: "Patch Up · {case}: {when} والی \"{label}\" کا وقت بدلا جا رہا ہے۔ نیا وقت ہم آپ کو بھیجیں گے۔",
    ta: "Patch Up · {case}: {when} அன்று இருந்த \"{label}\" மாற்றப்படுகிறது. புதிய நேரத்தை அனுப்புவோம்.",
    te: "Patch Up · {case}: {when}న ఉన్న \"{label}\" మారుతోంది. కొత్త సమయం మీకు పంపుతాం.",
    ml: "Patch Up · {case}: {when}ലെ \"{label}\" മാറ്റുകയാണ്. പുതിയ സമയം അറിയിക്കാം.",
  },
  reminder_24h: {
    en: "Patch Up · {case}: \"{label}\" is tomorrow at {time}.{pay} {link}",
    hi: "Patch Up · {case}: \"{label}\" कल {time} बजे है।{pay} {link}",
    ur: "Patch Up · {case}: \"{label}\" کل {time} بجے ہے۔{pay} {link}",
    ta: "Patch Up · {case}: \"{label}\" நாளை {time} மணிக்கு.{pay} {link}",
    te: "Patch Up · {case}: \"{label}\" రేపు {time}కి.{pay} {link}",
    ml: "Patch Up · {case}: \"{label}\" നാളെ {time}ന്.{pay} {link}",
  },
  reminder_1h: {
    en: "Patch Up · {case}: \"{label}\" starts in about an hour ({time}). The room opens 15 minutes before.{pay} {link}",
    hi: "Patch Up · {case}: \"{label}\" लगभग एक घंटे में ({time}) शुरू होगी। कमरा 15 मिनट पहले खुलेगा।{pay} {link}",
    ur: "Patch Up · {case}: \"{label}\" تقریباً ایک گھنٹے میں ({time}) شروع ہوگی۔ کمرہ 15 منٹ پہلے کھلے گا۔{pay} {link}",
    ta: "Patch Up · {case}: \"{label}\" சுமார் ஒரு மணி நேரத்தில் ({time}) தொடங்கும். அறை 15 நிமிடம் முன்பே திறக்கும்.{pay} {link}",
    te: "Patch Up · {case}: \"{label}\" సుమారు గంటలో ({time}) మొదలవుతుంది. గది 15 నిమిషాల ముందే తెరుచుకుంటుంది.{pay} {link}",
    ml: "Patch Up · {case}: \"{label}\" ഏകദേശം ഒരു മണിക്കൂറിനുള്ളിൽ ({time}) തുടങ്ങും. 15 മിനിറ്റ് മുമ്പ് മുറി തുറക്കും.{pay} {link}",
  },
  pay_nudge: {
    en: " Please pay for it in the app so the room can open.",
    hi: " कृपया ऐप में इसका भुगतान कर दें ताकि कमरा खुल सके।",
    ur: " براہِ کرم ایپ میں اس کی ادائیگی کر دیں تاکہ کمرہ کھل سکے۔",
    ta: " அறை திறக்க, செயலியில் கட்டணம் செலுத்துங்கள்.",
    te: " గది తెరుచుకోవాలంటే యాప్‌లో చెల్లించండి.",
    ml: " മുറി തുറക്കാൻ ആപ്പിൽ പണം അടയ്ക്കുക.",
  },
  conduct_closed: {
    en: "Patch Up: \"{case}\" was closed after a conduct review. You can read the conversation here: {link}",
    hi: "Patch Up: आचरण की समीक्षा के बाद \"{case}\" बंद कर दिया गया। बातचीत यहाँ पढ़ें: {link}",
    ur: "Patch Up: رویے کے جائزے کے بعد \"{case}\" بند کر دیا گیا۔ بات چیت یہاں پڑھیں: {link}",
    ta: "Patch Up: நடத்தை மதிப்பாய்வுக்குப் பின் \"{case}\" மூடப்பட்டது. உரையாடலை இங்கே படிக்கலாம்: {link}",
    te: "Patch Up: ప్రవర్తన సమీక్ష తర్వాత \"{case}\" మూసివేయబడింది. సంభాషణను ఇక్కడ చదవండి: {link}",
    ml: "Patch Up: പെരുമാറ്റ പരിശോധനയ്ക്ക് ശേഷം \"{case}\" അവസാനിപ്പിച്ചു. സംഭാഷണം ഇവിടെ വായിക്കാം: {link}",
  },
  expired_refund: {
    en: "Patch Up: \"{case}\" has reached the end of its 30 days and is now closed. Anything unused has been refunded.",
    hi: "Patch Up: \"{case}\" के 30 दिन पूरे हो गए और अब यह बंद है। जो इस्तेमाल नहीं हुआ, वह लौटा दिया गया है।",
    ur: "Patch Up: \"{case}\" کے 30 دن پورے ہو گئے اور اب یہ بند ہے۔ جو استعمال نہیں ہوا، وہ واپس کر دیا گیا ہے۔",
    ta: "Patch Up: \"{case}\" 30 நாட்களை நிறைவு செய்து மூடப்பட்டது. பயன்படுத்தாத தொகை திருப்பித் தரப்பட்டது.",
    te: "Patch Up: \"{case}\" 30 రోజులు పూర్తయ్యి మూసివేయబడింది. వాడని మొత్తం తిరిగి ఇవ్వబడింది.",
    ml: "Patch Up: \"{case}\" 30 ദിവസം പൂർത്തിയാക്കി അവസാനിച്ചു. ഉപയോഗിക്കാത്ത തുക തിരികെ നൽകി.",
  },
  expired_silent: {
    en: "Patch Up: \"{case}\" is now closed. We couldn't reach you for a week, so as the terms say, paid sittings that weren't held aren't refunded.",
    hi: "Patch Up: \"{case}\" अब बंद है। एक हफ़्ते तक आपसे संपर्क नहीं हो सका, इसलिए शर्तों के अनुसार जिन बैठकों का भुगतान हुआ पर वे नहीं हुईं, उनका पैसा वापस नहीं होगा।",
    ur: "Patch Up: \"{case}\" اب بند ہے۔ ایک ہفتے تک آپ سے رابطہ نہ ہو سکا، اس لیے شرائط کے مطابق جن نشستوں کی ادائیگی ہوئی مگر وہ نہیں ہوئیں، ان کی رقم واپس نہیں ہوگی۔",
    ta: "Patch Up: \"{case}\" இப்போது மூடப்பட்டது. ஒரு வாரமாக உங்களைத் தொடர்புகொள்ள முடியவில்லை; விதிகளின்படி நடக்காத கட்டண அமர்வுகளுக்குத் திருப்பித் தொகை இல்லை.",
    te: "Patch Up: \"{case}\" ఇప్పుడు మూసివేయబడింది. వారం పాటు మిమ్మల్ని సంప్రదించలేకపోయాం; నిబంధనల ప్రకారం జరగని చెల్లించిన సమావేశాలకు వాపసు ఉండదు.",
    ml: "Patch Up: \"{case}\" ഇപ്പോൾ അവസാനിച്ചു. ഒരാഴ്ചയായി നിങ്ങളെ ബന്ധപ്പെടാനായില്ല; നിബന്ധനകൾ പ്രകാരം നടക്കാത്ത പണമടച്ച സിറ്റിങ്ങുകൾക്ക് റീഫണ്ട് ഇല്ല.",
  },
  expired_team: {
    en: "Patch Up: \"{case}\" is now closed. Our team has closed it, and as the terms say, paid sittings that weren't held aren't refunded.",
    hi: "Patch Up: \"{case}\" अब बंद है। हमारी टीम ने इसे बंद किया है, और शर्तों के अनुसार जिन बैठकों का भुगतान हुआ पर वे नहीं हुईं, उनका पैसा वापस नहीं होगा।",
    ur: "Patch Up: \"{case}\" اب بند ہے۔ ہماری ٹیم نے اسے بند کیا ہے، اور شرائط کے مطابق جن نشستوں کی ادائیگی ہوئی مگر وہ نہیں ہوئیں، ان کی رقم واپس نہیں ہوگی۔",
    ta: "Patch Up: \"{case}\" இப்போது மூடப்பட்டது. எங்கள் குழு இதை மூடியது; விதிகளின்படி நடக்காத கட்டண அமர்வுகளுக்குத் திருப்பித் தொகை இல்லை.",
    te: "Patch Up: \"{case}\" ఇప్పుడు మూసివేయబడింది. మా బృందం దీన్ని మూసివేసింది; నిబంధనల ప్రకారం జరగని చెల్లించిన సమావేశాలకు వాపసు ఉండదు.",
    ml: "Patch Up: \"{case}\" ഇപ്പോൾ അവസാനിച്ചു. ഞങ്ങളുടെ ടീം ഇത് അവസാനിപ്പിച്ചു; നിബന്ധനകൾ പ്രകാരം നടക്കാത്ത പണമടച്ച സിറ്റിങ്ങുകൾക്ക് റീഫണ്ട് ഇല്ല.",
  },
  stalled: {
    en: "Patch Up: the 30 days for \"{case}\" are over and some sittings are still pending. Our team will call you soon. Please pick up so we can decide the next step together.",
    hi: "Patch Up: \"{case}\" के 30 दिन पूरे हो गए हैं और कुछ बैठकें बाकी हैं। हमारी टीम जल्द आपको फ़ोन करेगी। कृपया फ़ोन उठाइए ताकि हम मिलकर अगला कदम तय कर सकें।",
    ur: "Patch Up: \"{case}\" کے 30 دن پورے ہو گئے ہیں اور کچھ نشستیں باقی ہیں۔ ہماری ٹیم جلد آپ کو فون کرے گی۔ براہِ کرم فون اٹھائیے تاکہ ہم مل کر اگلا قدم طے کر سکیں۔",
    ta: "Patch Up: \"{case}\"க்கான 30 நாட்கள் முடிந்தன, சில அமர்வுகள் இன்னும் நிலுவையில் உள்ளன. எங்கள் குழு விரைவில் அழைக்கும். அடுத்த படியை ஒன்றாக முடிவு செய்ய அழைப்பை ஏற்றுக்கொள்ளுங்கள்.",
    te: "Patch Up: \"{case}\"కు 30 రోజులు ముగిశాయి, కొన్ని సమావేశాలు ఇంకా మిగిలి ఉన్నాయి. మా బృందం త్వరలో కాల్ చేస్తుంది. తదుపరి అడుగు కలిసి నిర్ణయించేందుకు దయచేసి కాల్ ఎత్తండి.",
    ml: "Patch Up: \"{case}\"ന്റെ 30 ദിവസം കഴിഞ്ഞു, ചില സിറ്റിങ്ങുകൾ ബാക്കിയുണ്ട്. ഞങ്ങളുടെ ടീം ഉടൻ വിളിക്കും. അടുത്ത ചുവട് ഒരുമിച്ച് തീരുമാനിക്കാൻ ദയവായി ഫോൺ എടുക്കുക.",
  },
  deadline: {
    en: "{days} days left for \"{case}\". Propose times for the sittings still pending so nothing is missed.",
    hi: "\"{case}\" के लिए {days} दिन बचे हैं। बाकी बैठकों के लिए समय सुझाइए ताकि कुछ छूट न जाए।",
    ur: "\"{case}\" کے لیے {days} دن باقی ہیں۔ باقی نشستوں کے لیے وقت تجویز کیجیے تاکہ کچھ رہ نہ جائے۔",
    ta: "\"{case}\"க்கு இன்னும் {days} நாட்கள் உள்ளன. எதுவும் தவறாமல் இருக்க, மீதமுள்ள அமர்வுகளுக்கு நேரம் பரிந்துரையுங்கள்.",
    te: "\"{case}\"కు ఇంకా {days} రోజులు ఉన్నాయి. ఏదీ తప్పిపోకుండా మిగిలిన సమావేశాలకు సమయాలు సూచించండి.",
    ml: "\"{case}\"ന് ഇനി {days} ദിവസം. ഒന്നും വിട്ടുപോകാതിരിക്കാൻ ബാക്കിയുള്ള സിറ്റിങ്ങുകൾക്ക് സമയം നിർദേശിക്കുക.",
  },
  extended: {
    en: "Patch Up: \"{case}\" has {days} more days. Propose times for the sittings still pending.",
    hi: "Patch Up: \"{case}\" को {days} दिन और मिले हैं। बाकी बैठकों के लिए समय सुझाइए।",
    ur: "Patch Up: \"{case}\" کو {days} دن اور ملے ہیں۔ باقی نشستوں کے لیے وقت تجویز کیجیے۔",
    ta: "Patch Up: \"{case}\"க்கு மேலும் {days} நாட்கள் கிடைத்துள்ளன. மீதமுள்ள அமர்வுகளுக்கு நேரம் பரிந்துரையுங்கள்.",
    te: "Patch Up: \"{case}\"కు మరో {days} రోజులు లభించాయి. మిగిలిన సమావేశాలకు సమయాలు సూచించండి.",
    ml: "Patch Up: \"{case}\"ന് {days} ദിവസം കൂടി ലഭിച്ചു. ബാക്കിയുള്ള സിറ്റിങ്ങുകൾക്ക് സമയം നിർദേശിക്കുക.",
  },
  callback_explain: {
    en: "Patch Up: thank you, {first}. We'll call you on {when} for a free 10-minute chat about how Patch Up works. No obligation.",
    hi: "Patch Up: शुक्रिया, {first}। हम आपको {when} को Patch Up के बारे में 10 मिनट की मुफ़्त बातचीत के लिए फ़ोन करेंगे। कोई बाध्यता नहीं।",
    ur: "Patch Up: شکریہ، {first}۔ ہم آپ کو {when} کو Patch Up کے بارے میں 10 منٹ کی مفت بات چیت کے لیے فون کریں گے۔ کوئی پابندی نہیں۔",
    ta: "Patch Up: நன்றி, {first}. Patch Up எப்படி செயல்படுகிறது என்பது பற்றி 10 நிமிட இலவச உரையாடலுக்கு {when} அன்று அழைப்போம். எந்தக் கட்டாயமும் இல்லை.",
    te: "Patch Up: ధన్యవాదాలు, {first}. Patch Up ఎలా పనిచేస్తుందో 10 నిమిషాల ఉచిత సంభాషణ కోసం {when}న కాల్ చేస్తాం. ఎలాంటి బాధ్యత లేదు.",
    ml: "Patch Up: നന്ദി, {first}. Patch Up എങ്ങനെ പ്രവർത്തിക്കുന്നു എന്നതിനെക്കുറിച്ച് 10 മിനിറ്റ് സൗജന്യ സംസാരത്തിനായി {when}ന് വിളിക്കാം. ഒരു ബാധ്യതയുമില്ല.",
  },
  callback_intake: {
    en: "Patch Up: thank you, {first}. Someone from our team will call you {at} to understand what's happening and set things up with you.",
    hi: "Patch Up: शुक्रिया, {first}। हमारी टीम से कोई आपको {at} फ़ोन करेगा, ताकि आपकी बात समझकर सब कुछ आपके साथ तय कर सके।",
    ur: "Patch Up: شکریہ، {first}۔ ہماری ٹیم سے کوئی آپ کو {at} فون کرے گا، تاکہ آپ کی بات سمجھ کر سب کچھ آپ کے ساتھ طے کر سکے۔",
    ta: "Patch Up: நன்றி, {first}. என்ன நடக்கிறது என்பதைப் புரிந்து உங்களுடன் ஏற்பாடு செய்ய எங்கள் குழுவிலிருந்து ஒருவர் {at} அழைப்பார்.",
    te: "Patch Up: ధన్యవాదాలు, {first}. ఏం జరుగుతోందో అర్థం చేసుకుని మీతో ఏర్పాట్లు చేయడానికి మా బృందం నుంచి ఒకరు {at} కాల్ చేస్తారు.",
    ml: "Patch Up: നന്ദി, {first}. എന്താണ് സംഭവിക്കുന്നതെന്ന് മനസ്സിലാക്കി കാര്യങ്ങൾ ഒരുക്കാൻ ഞങ്ങളുടെ ടീമിൽ നിന്ന് ഒരാൾ {at} വിളിക്കും.",
  },
  soon: { en: "soon", hi: "जल्द ही", ur: "جلد ہی", ta: "விரைவில்", te: "త్వరలో", ml: "ഉടൻ" },
  callback_missed: {
    en: "Patch Up: we tried to call you just now. We'll try again soon, or you can start a case yourself any time on Patch Up.",
    hi: "Patch Up: हमने अभी आपको फ़ोन करने की कोशिश की। हम जल्द फिर कोशिश करेंगे, या आप कभी भी Patch Up पर ख़ुद केस शुरू कर सकते हैं।",
    ur: "Patch Up: ہم نے ابھی آپ کو فون کرنے کی کوشش کی۔ ہم جلد پھر کوشش کریں گے، یا آپ کبھی بھی Patch Up پر خود کیس شروع کر سکتے ہیں۔",
    ta: "Patch Up: இப்போது உங்களை அழைக்க முயன்றோம். விரைவில் மீண்டும் முயல்வோம், அல்லது எப்போது வேண்டுமானாலும் Patch Up-இல் நீங்களே தொடங்கலாம்.",
    te: "Patch Up: ఇప్పుడే మీకు కాల్ చేయడానికి ప్రయత్నించాం. త్వరలో మళ్లీ ప్రయత్నిస్తాం, లేదా ఎప్పుడైనా Patch Upలో మీరే కేసు ప్రారంభించవచ్చు.",
    ml: "Patch Up: ഇപ്പോൾ നിങ്ങളെ വിളിക്കാൻ ശ്രമിച്ചു. ഉടൻ വീണ്ടും ശ്രമിക്കാം, അല്ലെങ്കിൽ എപ്പോൾ വേണമെങ്കിലും Patch Up-ൽ നിങ്ങൾക്കുതന്നെ തുടങ്ങാം.",
  },
  // the owner's in-app notifications: a title and a body
  n_declined_t: { en: "Please choose another expert", hi: "कृपया कोई और विशेषज्ञ चुनें", ur: "براہِ کرم کوئی اور ماہر چنیں", ta: "தயவுசெய்து வேறு நிபுணரைத் தேர்ந்தெடுங்கள்", te: "దయచేసి మరో నిపుణుడిని ఎంచుకోండి", ml: "ദയവായി മറ്റൊരു വിദഗ്ധനെ തിരഞ്ഞെടുക്കുക" },
  n_declined_b: { en: "{name} can't take your case.", hi: "{name} आपका केस नहीं ले पाएँगे।", ur: "{name} آپ کا کیس نہیں لے پائیں گے۔", ta: "{name} உங்கள் வழக்கை ஏற்க முடியாது.", te: "{name} మీ కేసు తీసుకోలేరు.", ml: "{name}ക്ക് നിങ്ങളുടെ കേസ് ഏറ്റെടുക്കാനാവില്ല." },
  n_active_t: { en: "Your panel is ready", hi: "आपका पैनल तैयार है", ur: "آپ کا پینل تیار ہے", ta: "உங்கள் குழு தயார்", te: "మీ ప్యానెల్ సిద్ధంగా ఉంది", ml: "നിങ്ങളുടെ പാനൽ തയ്യാർ" },
  n_active_b: { en: "Propose times for your first sitting.", hi: "अपनी पहली बैठक के लिए समय सुझाइए।", ur: "اپنی پہلی نشست کے لیے وقت تجویز کیجیے۔", ta: "உங்கள் முதல் அமர்வுக்கு நேரம் பரிந்துரையுங்கள்.", te: "మీ మొదటి సమావేశానికి సమయాలు సూచించండి.", ml: "ആദ്യ സിറ്റിങ്ങിന് സമയം നിർദേശിക്കുക." },
  n_picked_t: { en: "Times picked", hi: "समय चुन लिया गया", ur: "وقت چن لیا گیا", ta: "நேரங்கள் தேர்ந்தெடுக்கப்பட்டன", te: "సమయాలు ఎంచుకున్నారు", ml: "സമയം തിരഞ്ഞെടുത്തു" },
  n_picked_b: { en: "{label}: confirm a time once every expert has picked.", hi: "{label}: सभी विशेषज्ञों के चुनने के बाद एक समय पक्का करें।", ur: "{label}: تمام ماہرین کے چننے کے بعد ایک وقت طے کریں۔", ta: "{label}: எல்லா நிபுணர்களும் தேர்ந்ததும் ஒரு நேரத்தை உறுதிசெய்யுங்கள்.", te: "{label}: నిపుణులందరూ ఎంచుకున్నాక ఒక సమయాన్ని నిర్ధారించండి.", ml: "{label}: എല്ലാ വിദഗ്ധരും തിരഞ്ഞെടുത്താൽ ഒരു സമയം ഉറപ്പിക്കുക." },
  n_understanding_t: { en: "Your understanding note is ready", hi: "आपका समझ-पत्र तैयार है", ur: "آپ کی تفہیمی تحریر تیار ہے", ta: "உங்கள் புரிதல் குறிப்பு தயார்", te: "మీ అవగాహన పత్రం సిద్ధంగా ఉంది", ml: "നിങ്ങളുടെ ധാരണാ കുറിപ്പ് തയ്യാർ" },
  n_understanding_b: { en: "Please read it and acknowledge it.", hi: "कृपया पढ़कर स्वीकार करें।", ur: "براہِ کرم پڑھ کر تصدیق کریں۔", ta: "படித்து ஏற்றுக்கொள்ளுங்கள்.", te: "దయచేసి చదివి అంగీకరించండి.", ml: "വായിച്ച് അംഗീകരിക്കുക." },
  n_stalled_t: { en: "Your case is paused", hi: "आपका केस रुका हुआ है", ur: "آپ کا کیس رکا ہوا ہے", ta: "உங்கள் வழக்கு நிறுத்தி வைக்கப்பட்டுள்ளது", te: "మీ కేసు నిలిపివేయబడింది", ml: "നിങ്ങളുടെ കേസ് താൽക്കാലികമായി നിർത്തി" },
  n_stalled_b: { en: "Our team will call you to decide the next step.", hi: "अगला कदम तय करने के लिए हमारी टीम आपको फ़ोन करेगी।", ur: "اگلا قدم طے کرنے کے لیے ہماری ٹیم آپ کو فون کرے گی۔", ta: "அடுத்த படியை முடிவு செய்ய எங்கள் குழு அழைக்கும்.", te: "తదుపరి అడుగు నిర్ణయించేందుకు మా బృందం కాల్ చేస్తుంది.", ml: "അടുത്ത ചുവട് തീരുമാനിക്കാൻ ഞങ്ങളുടെ ടീം വിളിക്കും." },
  n_deadline_t: { en: "{days} days left", hi: "{days} दिन बचे हैं", ur: "{days} دن باقی ہیں", ta: "இன்னும் {days} நாட்கள்", te: "ఇంకా {days} రోజులు", ml: "ഇനി {days} ദിവസം" },
  n_extended_t: { en: "{days} more days", hi: "{days} दिन और", ur: "{days} دن اور", ta: "மேலும் {days} நாட்கள்", te: "మరో {days} రోజులు", ml: "{days} ദിവസം കൂടി" },
  n_closed_review_t: { en: "Case closed after review", hi: "समीक्षा के बाद केस बंद", ur: "جائزے کے بعد کیس بند", ta: "மதிப்பாய்வுக்குப் பின் வழக்கு மூடப்பட்டது", te: "సమీక్ష తర్వాత కేసు మూసివేయబడింది", ml: "പരിശോധനയ്ക്ക് ശേഷം കേസ് അവസാനിപ്പിച്ചു" },
  n_closed_time_t: { en: "Case closed: time ran out", hi: "केस बंद: समय पूरा हुआ", ur: "کیس بند: وقت پورا ہوا", ta: "வழக்கு மூடப்பட்டது: நேரம் முடிந்தது", te: "కేసు మూసివేయబడింది: సమయం ముగిసింది", ml: "കേസ് അവസാനിച്ചു: സമയം കഴിഞ്ഞു" },
} satisfies Record<string, Text>;

export type MessageKey = keyof typeof T;

export function msg(lang: string | null | undefined, key: MessageKey, vars: Record<string, string | number> = {}): string {
  const l = siteLang(lang);
  return T[key][l].replace(/\{(\w+)\}/g, (_, k: string) => (k in vars ? String(vars[k]) : `{${k}}`));
}

// dates and times in the case's language, always India time
const LOCALE: Record<SiteLang, string> = { en: "en-IN", hi: "hi-IN", ur: "ur-IN", ta: "ta-IN", te: "te-IN", ml: "ml-IN" };
export function when(d: Date, lang?: string | null): string {
  return new Intl.DateTimeFormat(LOCALE[siteLang(lang)], { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }).format(d);
}
export function timeOf(d: Date, lang?: string | null): string {
  return new Intl.DateTimeFormat(LOCALE[siteLang(lang)], { timeZone: "Asia/Kolkata", timeStyle: "short" }).format(d);
}
