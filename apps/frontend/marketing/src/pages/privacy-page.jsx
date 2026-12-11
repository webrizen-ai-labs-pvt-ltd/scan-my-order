import { Link } from 'react-router-dom';
import { LegalPage, GrievanceOfficer } from '../components/legal-page';
import { legal } from '../data/site';

const mail = (email) => <a href={`mailto:${email}`}>{email}</a>;

const sections = [
  {
    id: 'who-we-are',
    title: 'Who we are and what this covers',
    body: (
      <>
        <p>
          Scan My Order is a restaurant platform run by <strong>{legal.company}</strong> (“we”, “us”). It includes this website,
          the operations and admin panels restaurant staff sign in to, and the QR menu guests open at a table or counter.
        </p>
        <p>
          This policy explains what personal data passes through Scan My Order, why, and the choices you have. It is written to
          meet India’s Digital Personal Data Protection Act, 2023 and the Information Technology Act, 2000 and its rules.
        </p>
      </>
    ),
  },
  {
    id: 'roles',
    title: 'Our role: restaurants and guests',
    body: (
      <>
        <p>
          <strong>Restaurant businesses</strong> (brand owners, managers and their staff) hold accounts with us. For their
          account and billing data, we decide how the data is used and are responsible for it.
        </p>
        <p>
          <strong>Guests</strong> of a restaurant use the QR menu to order, pay, call a waiter or rate a visit. Each restaurant
          decides how it uses its guests’ data, for example for loyalty points or offers, and is responsible for it. We process
          that data on the restaurant’s behalf, under its instructions, to run the service. For questions about how a
          particular restaurant uses your data, contact that restaurant; we will help it answer you.
        </p>
      </>
    ),
  },
  {
    id: 'data-we-collect',
    title: 'Data we collect',
    body: (
      <>
        <p><strong>Restaurant accounts and staff</strong></p>
        <ul>
          <li>Name, work email, phone number, role and store, and a profile photo if one is added.</li>
          <li>Sign-in data: a hashed password, passkeys registered on your devices, or your Google account if you sign in with Google.</li>
          <li>Business details: brand and store names, addresses, contact numbers, GST and registration numbers, UPI IDs, menus, prices and photos.</li>
          <li>Activity in the panels: orders taken, payments recorded, menu and stock changes. Many of these are kept in an audit log with the staff member who made them.</li>
          <li>Subscription and billing records for the plan the business pays us for.</li>
        </ul>
        <p><strong>Guests</strong></p>
        <ul>
          <li>What you order, notes for the kitchen, table or pickup number, and order times.</li>
          <li>Your name and mobile number when you or the staff enter them, for example to place an order, join loyalty or receive a bill.</li>
          <li>Payment status and references. Card, UPI and bank details are entered on the payment provider’s page; we do not see or store them.</li>
          <li>Ratings and comments you leave about a visit, and waiter calls you make.</li>
          <li>If you allow notifications, a push subscription so we can tell you when your order is ready.</li>
        </ul>
        <p><strong>Everyone</strong></p>
        <ul>
          <li>Technical data needed to run and secure the service: IP address, browser and device type, and error logs.</li>
          <li>Details you send us when you contact us or apply for onboarding.</li>
        </ul>
      </>
    ),
  },
  {
    id: 'how-we-use',
    title: 'How we use it',
    body: (
      <ul>
        <li>To take, cook, serve and bill orders, and to show their progress to guests and staff.</li>
        <li>To process payments, issue bills and invoices, and keep the records Indian tax law requires.</li>
        <li>To run features a restaurant turns on, such as loyalty, dues accounts, reservations, reviews and campaigns.</li>
        <li>To sign people in, keep accounts secure, and prevent fraud and abuse such as spam waiter calls.</li>
        <li>To send service messages: order updates, password and security emails, and subscription notices.</li>
        <li>To fix problems and improve the product, using aggregated or technical data.</li>
        <li>To meet legal obligations and respond to lawful requests from authorities.</li>
      </ul>
    ),
  },
  {
    id: 'legal-basis',
    title: 'Consent and legitimate uses',
    body: (
      <>
        <p>
          We process personal data with consent, or for the legitimate uses the DPDP Act allows, such as providing a service
          you asked for, meeting a legal obligation, or responding to an emergency. Where we rely on consent, for example for
          push notifications or marketing from a restaurant, you can withdraw it at any time. Withdrawing consent does not
          affect processing that already happened.
        </p>
        <p>We do not sell personal data, and we do not use it for third-party advertising.</p>
      </>
    ),
  },
  {
    id: 'sharing',
    title: 'Who we share it with',
    body: (
      <>
        <p>We share personal data only as needed to run Scan My Order:</p>
        <ul>
          <li><strong>The restaurant you order from</strong>, which sees your orders, name and number, and the ratings you leave it.</li>
          <li>
            <strong>Payment providers.</strong> Guest payments go through the restaurant’s own Razorpay account; subscription
            payments to us go through PhonePe. They handle payment details under their own privacy policies.
          </li>
          <li>
            <strong>Service providers</strong> that host and run the platform for us: database and file storage (Supabase),
            application hosting (Render and Vercel), email delivery, browser push notification services, and Google for
            “Sign in with Google”.
          </li>
          <li><strong>Authorities</strong>, when the law requires it, or to protect the rights and safety of people or of the service.</li>
          <li><strong>A buyer or successor</strong>, if our business is merged or sold, under the same protections.</li>
        </ul>
        <p>
          Our service providers may store or process data outside India. We use providers with appropriate security, and we
          follow any restrictions the Government of India places on such transfers.
        </p>
      </>
    ),
  },
  {
    id: 'cookies',
    title: 'Cookies and storage on your device',
    body: (
      <p>
        We use your browser’s storage to keep you signed in, remember your cart and table, and save device settings such as
        which printer station a screen uses. We do not use advertising or cross-site tracking cookies. Clearing your
        browser’s storage signs you out and resets those settings.
      </p>
    ),
  },
  {
    id: 'retention',
    title: 'How long we keep it',
    body: (
      <>
        <p>
          We keep account data while the account is active. Order, payment and invoice records are kept for as long as Indian
          tax and accounting law requires, typically up to eight years. Technical logs are kept for a short period unless they
          are needed to investigate a security issue.
        </p>
        <p>
          When data is no longer needed, or when a restaurant closes its account and asks us to, we delete or anonymise it,
          except what we must keep by law.
        </p>
      </>
    ),
  },
  {
    id: 'security',
    title: 'Security',
    body: (
      <p>
        Data is encrypted in transit, passwords are stored only as hashes, staff see only the stores and features their role
        allows, and sensitive actions are recorded in an audit log. No system is perfectly secure; if a breach affects your
        personal data, we will inform you and the Data Protection Board of India as the law requires.
      </p>
    ),
  },
  {
    id: 'your-rights',
    title: 'Your rights',
    body: (
      <>
        <p>Under the DPDP Act you can:</p>
        <ul>
          <li>Ask for a summary of the personal data we process about you and who we have shared it with.</li>
          <li>Ask us to correct, complete, update or erase your personal data.</li>
          <li>Withdraw consent you gave earlier.</li>
          <li>Nominate another person to exercise these rights if you die or are unable to.</li>
          <li>Raise a grievance with us, and then with the Data Protection Board of India if you are not satisfied.</li>
        </ul>
        <p>
          Email {mail(legal.privacyEmail)} to use these rights. We may need to confirm who you are first. Guests can also ask
          the restaurant directly.
        </p>
      </>
    ),
  },
  {
    id: 'children',
    title: 'Children',
    body: (
      <p>
        Restaurant accounts are for adults only. Guests under 18 should order with a parent or guardian. We do not knowingly
        track children or show them targeted advertising. If you believe a child’s data was collected without a guardian’s
        consent, contact us and we will delete it.
      </p>
    ),
  },
  {
    id: 'changes',
    title: 'Changes to this policy',
    body: (
      <p>
        We may update this policy as the product or the law changes. We will change the date at the top, and tell restaurant
        account holders by email or in the panel when the changes are significant. See also our{' '}
        <Link to="/terms">Terms of Service</Link>.
      </p>
    ),
  },
  {
    id: 'grievance',
    title: 'Grievance Officer and contact',
    body: (
      <>
        <p>
          In line with the Information Technology Act, 2000, its rules, and the DPDP Act, 2023, we have a Grievance Officer
          for complaints about personal data or about the service:
        </p>
        <GrievanceOfficer />
        <p>For anything else about privacy, write to {mail(legal.privacyEmail)}.</p>
      </>
    ),
  },
];

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy Policy"
      description="How Scan My Order collects, uses and protects personal data of restaurants and their guests, and how to reach our Grievance Officer."
      intro={<p>Your data runs your restaurant or your meal, and that is all we use it for. Here is exactly what we collect and why.</p>}
      sections={sections}
    />
  );
}
