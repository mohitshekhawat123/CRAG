import { Link } from "react-router-dom";

// Vendor templates. Edit the timeframes, support contact and service area before launch.
const policies = {
  terms: [
    "Terms of service",
    ["Using this store", "Provide accurate delivery and contact details. Keep your sign-in details private and tell us if you notice an order you did not place."],
    ["Prices and availability", "Prices are shown in Indian rupees, including applicable taxes. Checkout shows the shipping fee and accepted discounts. Items in a cart are not reserved until you place an order."],
    ["Order changes", "We may cancel an order if stock is unavailable or payment fails. If we have received payment for a cancelled order, we will arrange a refund. Contact support with your order number for help."],
  ],
  privacy: [
    "Privacy policy",
    ["Information we use", "We use your name, email, delivery address and phone number to manage your account, fulfil orders and assist with returns. Account cookies keep you signed in. We also record request information to protect the store from abuse."],
    ["Service providers", "Delivery partners receive the details they need to ship your parcel. Razorpay handles online payments. We retain payment references and order records. If order email is enabled, our email provider processes your address and order summary."],
    ["Your choices", "Review text and ratings can appear publicly. Avoid sharing personal details in reviews. Contact us to request a copy, correction or deletion of your information. We may retain records needed for accounting or unresolved orders."],
  ],
  refunds: [
    "Refund policy",
    ["Before dispatch", "Open My Orders to cancel before shipment. A paid online order shows a pending refund until Razorpay confirms processing. Unpaid online reservations expire after 30 minutes."],
    ["After dispatch", "For damaged or incorrect items, contact us within seven days of delivery with your order number and photos. Keep the packaging while we review your request. Please wait for return instructions before sending an item back."],
    ["Receiving funds", "Approved online refunds go to your original payment method. Allow 5–7 business days after processing for your bank to post the credit. For cash on delivery, our team will arrange the refund with you directly."],
  ],
  shipping: [
    "Shipping policy",
    ["Delivery area and timing", "We ship to serviceable pin codes in India. Allow 1–3 business days for preparation and typically 3–7 business days for delivery after dispatch. Remote areas and public holidays may extend these estimates."],
    ["Shipping fees", "Standard shipping is ₹79 for a merchandise subtotal below ₹999 and free from ₹999. We calculate the threshold before applying coupons. Check the final amount at checkout."],
    ["Tracking and delays", "Follow your order in My Orders. If your parcel is delayed or your address needs a correction, contact us with your order number as soon as possible."],
  ],
};

export default function Policy({ page }) {
  const [title, ...sections] = policies[page];
  return <article className="max-w-3xl mx-auto px-5 py-16">
    <p className="text-xs font-bold tracking-widest uppercase">CRAG / Customer care</p>
    <h1 className="mt-3 text-4xl font-black tracking-tight">{title}</h1>
    {sections.map(([heading, body]) => <section key={heading} className="mt-8 border-t pt-6">
      <h2 className="font-bold text-xl">{heading}</h2>
      <p className="mt-2 leading-7 text-gray-700">{body}</p>
    </section>)}
    <Link className="inline-block mt-8 py-3 underline" to="/contacts">Contact support</Link>
  </article>;
}
