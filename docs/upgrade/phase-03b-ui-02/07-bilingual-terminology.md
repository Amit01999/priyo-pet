# English and Bengali terminology · বাংলা ও ইংরেজি পরিভাষা

**Proposed word choices · D11/D12 approval pending.** This review register covers core concepts. Exact existing keys and surfaces are maintained in `design-preview/translations.ts`. Display labels can vary by context. Owners and Bengali-speaking staff should review differences with a veterinarian and finance lead.

| Concept | Proposed Bengali | Use and review notes |
| --- | --- | --- |
| Client / guardian | ক্লায়েন্ট / অভিভাবক | Use অভিভাবক in pet context and ক্লায়েন্ট for the account when disambiguation matters. |
| Pet / patient | পোষা প্রাণী / রোগী | Use রোগী for a visit. Keep animal names as entered. |
| Appointment / check-in / no-show | অ্যাপয়েন্টমেন্ট / আগমন নথিভুক্ত করুন / আসেননি | Distinguish scheduling, arrival, completion and absence. |
| Consultation / visit / clinical notes | চিকিৎসা পরামর্শ / ভিজিট / চিকিৎসকের নোট | Review terminology with clinicians. |
| Prescription / draft / finalized / amended | প্রেসক্রিপশন / খসড়া / চূড়ান্ত / সংশোধিত | Previous finalized versions remain separately accessible. |
| Medical history / allergy / handling warning | চিকিৎসার ইতিহাস / অ্যালার্জি সতর্কতা / ধরার সময় সতর্কতা | Prompt review even without red color. Clinical terminology pending. |
| Vaccination / deworming / checkup / follow-up | টিকা / কৃমিনাশক / স্বাস্থ্য পরীক্ষা / ফলো-আপ | Treatments, due dates and appointment reasons are distinct. |
| Invoice / receipt | বিল / রসিদ | Use invoice number as stored. Keep PDF controls separate. |
| Payment / partial / unpaid / paid | পরিশোধ / আংশিক / অপরিশোধিত / পরিশোধিত | Label tender separately from order status. |
| Outstanding balance / discount / refund | বকেয়া / ছাড় / টাকা ফেরত | Cancelled paid invoices need explicit refund evidence. D06/D18. |
| Revenue / collections / profit | আয় / আদায় / লাভ | Recognized revenue differs from tender and profitability. D06/D12/D21. |
| Stock on hand / available / low stock | মোট মজুত / বিক্রয়যোগ্য মজুত / মজুত কম | Physical includes expired and held units. |
| Batch / expiry / expired / quarantined | ব্যাচ / মেয়াদ / মেয়াদোত্তীর্ণ / আলাদা রাখা | D05/D20 define eligibility and expiry boundary. |
| Unit conversion / strip / box | একক রূপান্তর / পাতা / বাক্স | Pack factors are SKU-specific. Confirm medicine terminology under D05/D11. |
| Commission / cash closing / difference | কমিশন / দিনের নগদ হিসাব বন্ধ / পার্থক্য | D19/D21 decide settlement labels and meaning. |
| Administrator / doctor / receptionist / manager | অ্যাডমিন / চিকিৎসক / রিসেপশন / ম্যানেজার | Use role title in related navigation. |
| Permissions / read only / permission denied | অনুমতি / শুধু দেখার নথি / অনুমতি নেই | Use direct reason and safe next action. |
| Save / cancel / confirm / retry | সংরক্ষণ / বাতিল / নিশ্চিত করুন / আবার চেষ্টা করুন | Use a verb. Show consequences for destructive actions. |
| Scheduled / arrived / in progress / completed / cancelled | নির্ধারিত / এসেছেন / চলছে / সম্পন্ন / বাতিল | Status conveys words as well as color. |
| Network unavailable / stale information | নেটওয়ার্ক সংযোগ নেই / তথ্য পুরোনো হতে পারে | Describe retry and whether entries remain visible. |
| Invalid field / duplicate phone / no matching records | তথ্য যাচাই করুন / একই ফোন নম্বর / মেলানো তথ্য পাওয়া যায়নি | Use an actionable local message without claiming a merge or confirmed save. |

Use local Noto Sans Bengali (regular and bold), 14 px main controls where practical and additional Bengali line spacing. Preserve medicine and generic names, diagnoses entered in English, proper names, reference IDs and user content. Render BDT using en-BD/bn-BD and business dates in Asia/Dhaka. Browser-native date placeholders, pickers and numeral appearance can follow OS/browser settings. Test mixed Bengali/Latin input, normalized Bangladesh phone numbers, conjunct forms, accessible name matches, drawers, badges, money columns and large totals. Review the final printouts with a Bengali reader at actual size. Time-zone/money fixture and search correctness are local evidence. Hosted timing and staff terminology acceptance remain pending.
