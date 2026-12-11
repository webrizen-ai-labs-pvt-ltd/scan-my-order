import { Link } from 'react-router-dom';
import { LegalPage, GrievanceOfficer } from '../components/legal-page';
import { legal } from '../data/site';

const sections = [
  {
    id: 'agreement',
    title: 'Agreement',
    body: (
      <>
        <p>
          These terms are an agreement between you and <strong>{legal.company}</strong> (“we”, “us”) for the use of Scan My
          Order: this website, the operations and admin panels, and the QR menu. By creating an account, signing in, or
          using the QR menu, you agree to them. If you use Scan My Order for a business, you confirm you are allowed to
          accept these terms for it.
        </p>
        <p>
          How we handle personal data is described in our <Link to="/privacy">Privacy Policy</Link>, which is part of these terms.
        </p>
      </>
    ),
  },
  {
    id: 'service',
    title: 'The service',
    body: (
      <p>
        Scan My Order gives restaurants QR menus, a POS, a kitchen display, table and order management, payments
        integration, inventory and related tools. We may add, change or remove features over time. Some features depend on
        the plan a business subscribes to.
      </p>
    ),
  },
  {
    id: 'accounts',
    title: 'Accounts and staff',
    body: (
      <ul>
        <li>Give accurate information and keep it up to date.</li>
        <li>Keep passwords and passkeys safe. You are responsible for what happens under your account and your staff’s accounts.</li>
        <li>Brand owners decide who gets access and at what role, and should remove staff who leave.</li>
        <li>Tell us straight away at <a href={`mailto:${legal.grievanceEmail}`}>{legal.grievanceEmail}</a> if you think an account has been misused.</li>
      </ul>
    ),
  },
  {
    id: 'subscriptions',
    title: 'Plans, trial and payment',
    body: (
      <>
        <ul>
          <li>New brands get a free trial. After it, a paid plan is needed to keep taking new orders.</li>
          <li>Plans are billed monthly in advance, in Indian rupees, through PhonePe. Prices and what each plan includes are shown in the panel and on our <Link to="/pricing">pricing page</Link>.</li>
          <li>If a plan is not renewed, there is a short grace period. After that, new orders are paused until you renew; you can still sign in, settle open bills, see your data and pay.</li>
          <li>Fees are not refundable for a period already started, except where the law requires a refund or we agree otherwise in writing.</li>
          <li>Applicable taxes, such as GST, are added to the fees. We may change prices with at least 30 days’ notice; the new price applies from your next billing period.</li>
        </ul>
      </>
    ),
  },
  {
    id: 'restaurant-payments',
    title: 'Payments from guests',
    body: (
      <>
        <p>
          Guest payments go to the restaurant, not to us. Online payments run through the restaurant’s own payment provider
          account (for example Razorpay), or to its own UPI ID. We take no commission on orders.
        </p>
        <p>
          The restaurant is responsible for its payment provider account, refunds, chargebacks, prices, taxes on its bills,
          and its dealings with guests. We are not a party to the sale of food or drink between a restaurant and its guests.
        </p>
      </>
    ),
  },
  {
    id: 'restaurant-duties',
    title: 'Restaurant responsibilities',
    body: (
      <ul>
        <li>Your menus, prices, photos, allergen, dietary and spice information are accurate. The food, its safety and its quality are your responsibility.</li>
        <li>You hold the licences your business needs, such as FSSAI registration and GST registration where required.</li>
        <li>You have a lawful basis to collect your guests’ personal data and use it, for example for loyalty or campaigns, and you honour their requests about it.</li>
        <li>Content you upload is yours or you have the right to use it, and it does not infringe anyone’s rights.</li>
      </ul>
    ),
  },
  {
    id: 'guests',
    title: 'Guests using the QR menu',
    body: (
      <p>
        When you order through a restaurant’s QR menu, your order is with that restaurant. Questions about food, prices,
        bills or refunds go to the restaurant. Please use waiter calls and ratings honestly; we may limit their use to stop
        spam.
      </p>
    ),
  },
  {
    id: 'acceptable-use',
    title: 'Acceptable use',
    body: (
      <>
        <p>You must not:</p>
        <ul>
          <li>Break the law, or use the service to sell anything illegal.</li>
          <li>Upload content that is unlawful, misleading, obscene, defamatory or infringes someone’s rights.</li>
          <li>Try to access accounts, stores or data that are not yours, or test our security without written permission.</li>
          <li>Disrupt the service, overload it, or scrape it by automated means.</li>
          <li>Copy, resell or reverse engineer the software, except where the law allows it.</li>
        </ul>
        <p>We may remove content or suspend accounts that break these rules, and tell you why where the law allows.</p>
      </>
    ),
  },
  {
    id: 'your-data',
    title: 'Your data and content',
    body: (
      <p>
        Your business data, menus and content remain yours. You give us permission to host, process and display them only to
        run Scan My Order for you. On request we will help you export your data. The software, design and the Scan My Order
        name and logo belong to us.
      </p>
    ),
  },
  {
    id: 'availability',
    title: 'Availability and changes',
    body: (
      <p>
        We work to keep Scan My Order available, but it may be interrupted for maintenance, updates, or problems outside our
        control, such as internet, hosting or payment provider outages. Keep a fallback way to take orders and payments
        during an outage.
      </p>
    ),
  },
  {
    id: 'liability',
    title: 'Disclaimers and liability',
    body: (
      <>
        <p>
          The service is provided “as is” and “as available”. To the extent the law allows, we do not promise it will be
          error-free or meet every need.
        </p>
        <p>
          To the extent the law allows, we are not liable for indirect or consequential losses, such as lost profits, lost
          sales or lost data. Our total liability for any claim is limited to the fees the business paid us in the three
          months before the event that caused the claim. Nothing in these terms limits liability that cannot be limited by law.
        </p>
      </>
    ),
  },
  {
    id: 'termination',
    title: 'Ending the agreement',
    body: (
      <p>
        You can stop using Scan My Order and ask us to close your account at any time. We may suspend or end access for
        unpaid fees or a serious breach of these terms. After an account closes, we delete its data as described in the
        Privacy Policy, except records we must keep by law.
      </p>
    ),
  },
  {
    id: 'law',
    title: 'Governing law and disputes',
    body: (
      <p>
        These terms are governed by the laws of India. We will first try to settle any dispute through our Grievance
        Officer. If that does not work, the dispute will be decided by the competent courts in India.
      </p>
    ),
  },
  {
    id: 'changes',
    title: 'Changes to these terms',
    body: (
      <p>
        We may update these terms. We will change the date at the top, and tell business account holders by email or in the
        panel at least 15 days before significant changes take effect. Continuing to use the service after that means you
        accept the new terms.
      </p>
    ),
  },
  {
    id: 'grievance',
    title: 'Grievance Officer and contact',
    body: (
      <>
        <p>
          In line with the Information Technology Act, 2000 and its rules, complaints about the service, content on it, or
          these terms can be sent to our Grievance Officer:
        </p>
        <GrievanceOfficer />
      </>
    ),
  },
];

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of Service"
      description="The terms for using Scan My Order, for restaurants and their guests, including plans, payments and how to reach our Grievance Officer."
      intro={<p>The rules for using Scan My Order, written plainly. If anything is unclear, ask us before you agree.</p>}
      sections={sections}
    />
  );
}
