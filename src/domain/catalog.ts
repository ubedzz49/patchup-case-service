export const SUBTYPES: Record<string, string[]> = {
  siblings: ["brothers", "sisters", "brother_sister", "parents_care", "favouritism", "jealousy"],
  parent_child: ["father_son", "father_daughter", "mother_son", "mother_daughter", "career", "marriage_choice", "respect", "elder_care"],
  husband_wife: ["communication", "trust", "household", "money_home", "children", "in_laws_living", "relocation"],
  in_laws: ["mil_dil", "son_in_law", "joint_family"],
  property: ["ancestral_house", "land", "division", "will", "business_share"],
  money: ["family_loan", "friend_loan", "shared_expenses", "support"],
  family_business: ["partnership", "roles", "exit"],
  relatives: ["cousins", "uncles_aunts", "extended", "functions", "boycott"],
  friends: ["trust", "money", "misunderstanding", "business"],
  beliefs: ["inter_faith", "religious_practice", "generation_gap"],
  neighbours: ["shared_space", "boundaries", "noise"],
  other: ["other"],
};
export const CATEGORIES = Object.keys(SUBTYPES);
export const SCHOLAR_RELIGIONS = ["islam", "hinduism", "christianity", "sikhism"];
export const CASE_DAYS = 30;
// group disputes: up to four people in one case (a family of brothers, a joint family)
export const MAX_PARTIES = Number(process.env.MAX_PARTIES ?? 4);
// spoken languages a sitting can be held in
export const LANGUAGES = ["en", "hi", "ur", "bn", "mr", "gu", "pa", "ta", "te", "kn", "ml"];
