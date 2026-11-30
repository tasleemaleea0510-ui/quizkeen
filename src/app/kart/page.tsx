import type { Metadata } from "next";
import KartApp from "@/components/kart/KartApp";
import "./kart.css";

export const metadata: Metadata = {
  title: "Keen Kart · QuizKeen",
  description:
    "Keen Kart är QuizKeen-läget där klassen kör 3D-kart: elva banor, items, drift och rumskoder för upp till 80 spelare.",
};

export default function KartPage() {
  return <KartApp />;
}
