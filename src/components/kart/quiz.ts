/**
 * The question a power-up asks before you may use it.
 *
 * A race room has no quiz attached — the lobby only carries a room code — so
 * Keen Kart brings its own small bank of school-level questions. They are
 * deliberately short and general: the point is a two-second decision at
 * 50 km/h, not an exam. Correct answers unlock the item; a wrong one (or no
 * answer at all) costs the item and slows the kart for a couple of seconds.
 */
export type KartQuestion = {
  text: string;
  options: string[];
  answer: number;
};

export const KART_QUESTIONS: KartQuestion[] = [
  { text: "Vilken planet ligger närmast solen?", options: ["Merkurius", "Venus", "Jorden", "Mars"], answer: 0 },
  { text: "Hur många ben har en spindel?", options: ["Sex", "Åtta", "Tio", "Tolv"], answer: 1 },
  { text: "Vad heter Sveriges huvudstad?", options: ["Göteborg", "Malmö", "Stockholm", "Uppsala"], answer: 2 },
  { text: "Vilket ämne har kemiskt tecken O?", options: ["Guld", "Syre", "Väte", "Kol"], answer: 1 },
  { text: "Hur många minuter går det på en timme?", options: ["30", "45", "60", "100"], answer: 2 },
  { text: "Vilket hav ligger öster om Sverige?", options: ["Nordsjön", "Östersjön", "Atlanten", "Medelhavet"], answer: 1 },
  { text: "Vad kallas det när vatten blir till is?", options: ["Avdunstning", "Frysning", "Smältning", "Kondensering"], answer: 1 },
  { text: "Vilket djur är ett däggdjur?", options: ["Ödla", "Fisk", "Fladdermus", "Fågel"], answer: 2 },
  { text: "Vad är 7 × 8?", options: ["54", "56", "58", "64"], answer: 1 },
  { text: "Vem skrev 'Romeo och Julia'?", options: ["Charles Dickens", "William Shakespeare", "Jane Austen", "Mark Twain"], answer: 1 },
  { text: "Vilket grundämne har kemiskt tecken Fe?", options: ["Järn", "Fluor", "Fosfor", "Fransium"], answer: 0 },
  { text: "Hur många sidor har en kub?", options: ["Fyra", "Sex", "Åtta", "Tolv"], answer: 1 },
  { text: "Vad heter det högsta berget i Sverige?", options: ["Kebnekaise", "Sarektjåkkå", "Helags", "Åreskutan"], answer: 0 },
  { text: "Vilken färg får du om du blandar blått och gult?", options: ["Grönt", "Lila", "Orange", "Brunt"], answer: 0 },
  { text: "Vad betyder 'hej' på engelska?", options: ["Goodbye", "Hello", "Please", "Thanks"], answer: 1 },
  { text: "Hur många månader har ett år?", options: ["10", "11", "12", "13"], answer: 2 },
  { text: "Vilket organ pumpar blodet i kroppen?", options: ["Lungan", "Hjärtat", "Levern", "Njurarna"], answer: 1 },
  { text: "Vad är Sveriges nationaldag?", options: ["1 maj", "6 juni", "24 december", "1 januari"], answer: 1 },
  { text: "Vilken kontinent ligger Egypten i?", options: ["Asien", "Afrika", "Europa", "Sydamerika"], answer: 1 },
  { text: "Vad kallas den process där växter gör syre?", options: ["Fotosyntes", "Förbränning", "Andning", "Jäsning"], answer: 0 },
  { text: "Hur många spelare står i ett fotbollslag på planen?", options: ["9", "10", "11", "12"], answer: 2 },
  { text: "Vilket land har huvudstaden Oslo?", options: ["Danmark", "Norge", "Finland", "Island"], answer: 1 },
  { text: "Vad är 100 − 37?", options: ["63", "67", "73", "77"], answer: 0 },
  { text: "Vilken gas behöver vi för att andas?", options: ["Kväve", "Koldioxid", "Syre", "Vätgas"], answer: 2 },
];

let last = -1;

/** A question that is not the same as the one the last box asked. */
export function rollQuestion(rnd: () => number = Math.random): KartQuestion {
  let i = Math.floor(rnd() * KART_QUESTIONS.length);
  if (KART_QUESTIONS.length > 1 && i === last) i = (i + 1) % KART_QUESTIONS.length;
  last = i;
  return KART_QUESTIONS[i]!;
}
