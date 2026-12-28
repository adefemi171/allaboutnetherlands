import news from "../../data/official-news.json";
import notes from "../../data/expat-briefs.json";
import { tripEditions, province, tripURL } from "../../data/trips";

// Public, published editorial data only. The mail worker never needs GitHub access.
export function GET() {
  const cutoff = Date.parse(news.checked) - 30 * 86400000;
  return Response.json({
    checked: news.checked,
    items: news.items.filter(item => Date.parse(item.date) >= cutoff),
    deadlines: notes.filter(note => note.date && note.date >= news.checked),
    trips: tripEditions.slice(-3).map(edition => ({
      month: edition.month,
      url: tripURL(edition.month),
      regions: edition.regions.map(({code, pick}) => ({code, province: province(code), ...pick})),
    })),
  });
}
