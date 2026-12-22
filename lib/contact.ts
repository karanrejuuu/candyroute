/** Digits with country code. Ten-digit numbers are Indian. Null when there is nothing to dial. */
export function dialable(phone: string): string | null {
  const d = phone.replace(/\D/g, "").replace(/^0+(?=\d{10}$)/, "");
  if (d.length < 7) return null;
  return d.length === 10 ? `91${d}` : d;
}
export const telUrl = (phone: string) => {
  const d = dialable(phone);
  return d && `tel:+${d}`;
};
export function whatsappUrl(phone: string, text: string): string | null {
  const d = dialable(phone);
  return d && `https://wa.me/${d}?text=${encodeURIComponent(text)}`;
}

type Lang = "en" | "hi";
const hello = (owner: string, lang: Lang) => (lang === "hi" ? `नमस्ते${owner ? ` ${owner} जी` : ""},` : `Hello${owner ? ` ${owner}` : ""},`);

export function stockMessage(owner: string, business: string, products: string[], lang: Lang): string {
  return lang === "hi"
    ? `${hello(owner, lang)} ${business} से। आपके पास ${products.join(" और ")} के कितने पैकेट बचे हैं? क्या और भेज दें?`
    : `${hello(owner, lang)} this is ${business}. How many packets of ${products.join(" and ")} do you have left? Shall we send more?`;
}
export function moneyMessage(owner: string, business: string, amount: string, lang: Lang): string {
  return lang === "hi"
    ? `${hello(owner, lang)} ${business} से। आपका ${amount} बाकी है। कृपया सुविधा होने पर भुगतान कर दें। धन्यवाद।`
    : `${hello(owner, lang)} this is ${business}. Your balance is ${amount}. Please pay when convenient. Thank you.`;
}
