import React from 'react';
import { Link } from 'react-router-dom';
import { useStorefront } from '@/common/context/StorefrontContext';
import styles from './legal.module.css';

function formatDisplayPhone(rawPhone: string): string {
  const digits = (rawPhone || '919390771123').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  }
  if (digits.length === 10) {
    return `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`;
  }
  return `+${digits}`;
}

function LegalShell({
  eyebrow,
  title,
  children,
}: {
  eyebrow: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className={styles.pageContainer}>
      <div className={styles.wrapper}>
        <div className={styles.header}>
          <span className={styles.eyebrow}>{eyebrow}</span>
          <h1 className={styles.title}>{title}</h1>
          <p className={styles.meta}>
            Teepresso • Amberpet, Hyderabad, Telangana, India • Effective December 2026
          </p>
        </div>

        <div className={styles.card}>{children}</div>

        <div className={styles.navLinks}>
          <Link to="/terms">Terms &amp; Conditions</Link>
          <Link to="/refund-policy">Refund &amp; Cancellation Policy</Link>
          <Link to="/shipping-policy">Shipping Policy</Link>
          <Link to="/privacy-policy">Privacy Policy</Link>
          <Link to="/contact">Contact Us</Link>
        </div>
      </div>
    </div>
  );
}

export function TermsPage() {
  return (
    <LegalShell eyebrow="Legal &amp; Storefront Terms" title="Terms &amp; Conditions">
      <div className={styles.section}>
        <h2>1. Business Information</h2>
        <p>
          This website is operated by <strong>Teepresso</strong>, registered at{' '}
          <strong>Amberpet, Hyderabad, Telangana, India</strong>. By placing an order or using our
          website, you agree to these Terms &amp; Conditions.
        </p>
      </div>

      <div className={styles.section}>
        <h2>2. Custom Apparel Orders &amp; Mockups</h2>
        <p>
          All products offered on Teepresso are customized and printed to your specifications.
          Please verify garment sizes, colours, quantities, delivery address, and uploaded artwork
          carefully before completing payment. Where digital mockup proofing applies, production
          proceeds based on your approved design.
        </p>
      </div>

      <div className={styles.section}>
        <h2>3. Pricing &amp; Payments</h2>
        <p>
          All prices are listed in Indian Rupees (INR). Online payments are processed securely via
          Razorpay (UPI, cards, netbanking, and wallets). Orders enter production once payment is
          confirmed.
        </p>
      </div>

      <div className={styles.section}>
        <h2>4. No Refunds &amp; No Cancellations</h2>
        <p>
          Because every order is custom-printed to order, <strong>all sales are final</strong>.
          We do not accept order cancellations, returns, or refunds once an order is placed. Please
          review our{' '}
          <Link to="/refund-policy" style={{ textDecoration: 'underline', color: '#482719' }}>
            Refund &amp; Cancellation Policy
          </Link>{' '}
          for full details.
        </p>
      </div>

      <div className={styles.section}>
        <h2>5. Intellectual Property &amp; Artwork Rights</h2>
        <p>
          You confirm that you own or hold valid rights to any logos, graphics, or text uploaded
          for printing. Teepresso reserves the right to decline artwork that infringes third-party
          rights or applicable Indian law.
        </p>
      </div>

      <div className={styles.section}>
        <h2>6. Governing Law</h2>
        <p>
          These terms are governed by the laws of India, with exclusive jurisdiction in the courts
          of Hyderabad, Telangana.
        </p>
      </div>
    </LegalShell>
  );
}

export function RefundPolicyPage() {
  return (
    <LegalShell eyebrow="Order Policy" title="Refund &amp; Cancellation Policy">
      <div className={styles.notice}>
        All Teepresso orders are custom-made and printed specifically for your group or event.{' '}
        <strong>No cancellations, returns, or refunds are offered once an order is placed.</strong>
      </div>

      <div className={styles.section}>
        <h2>1. Cancellations</h2>
        <p>
          Orders enter artwork preparation, material allocation, and production immediately after
          payment confirmation. As a result, orders cannot be cancelled or modified after payment.
        </p>
      </div>

      <div className={styles.section}>
        <h2>2. Refunds &amp; Returns</h2>
        <p>
          Teepresso follows a strict <strong>no-refund and no-return policy</strong> on all custom
          and bulk apparel orders. Please double-check size counts, garment colours, artwork
          placement, and shipping details before completing payment.
        </p>
      </div>

      <div className={styles.section}>
        <h2>3. Need Assistance?</h2>
        <p>
          For any questions about an order before or after dispatch, reach out to{' '}
          <a href="mailto:hello@teepresso.com" style={{ textDecoration: 'underline', color: '#482719' }}>
            hello@teepresso.com
          </a>{' '}
          with your Order ID.
        </p>
      </div>
    </LegalShell>
  );
}

export function ShippingPolicyPage() {
  return (
    <LegalShell eyebrow="Fulfillment" title="Shipping &amp; Delivery Policy">
      <div className={styles.section}>
        <h2>1. Production &amp; Dispatch Timelines</h2>
        <ul>
          <li>
            <strong>Standard Orders:</strong> Typical production and delivery take 7–14 business days
            across India, depending on order volume and mockup approval timing.
          </li>
          <li>
            <strong>Express Processing:</strong> Urgent orders (selected at checkout with the 20%
            priority fee) are prioritized for faster dispatch.
          </li>
        </ul>
      </div>

      <div className={styles.section}>
        <h2>2. Shipping Coverage &amp; Tracking</h2>
        <p>
          Orders are dispatched from our facility in Amberpet, Hyderabad via courier partners across
          India. You can view live order status anytime on the{' '}
          <Link to="/my-orders" style={{ textDecoration: 'underline', color: '#482719' }}>
            My Orders
          </Link>{' '}
          page.
        </p>
      </div>

      <div className={styles.section}>
        <h2>3. Delivery Address Accuracy</h2>
        <p>
          Customers are responsible for providing a complete, accurate delivery address and active
          phone number at checkout. Delays caused by incomplete address details or unreachable
          recipient phone numbers are outside courier control.
        </p>
      </div>
    </LegalShell>
  );
}

export function PrivacyPolicyPage() {
  return (
    <LegalShell eyebrow="Data &amp; Security" title="Privacy Policy">
      <div className={styles.section}>
        <h2>1. Information We Collect</h2>
        <p>
          When you create an account or place an order with <strong>Teepresso</strong>, we collect
          your name, email address, phone number, organization name (if provided), delivery address,
          and custom artwork or voice notes needed to fulfill your order.
        </p>
      </div>

      <div className={styles.section}>
        <h2>2. How We Use Your Information</h2>
        <ul>
          <li>To prepare design proofs, manufacture your apparel, and deliver your order.</li>
          <li>To send order status updates and respond to customer support requests.</li>
          <li>To maintain your order history inside your Teepresso account.</li>
        </ul>
      </div>

      <div className={styles.section}>
        <h2>3. Payment Security</h2>
        <p>
          Online payments are processed through Razorpay. Teepresso does not collect, store, or
          have access to your card numbers, CVV, UPI PIN, or netbanking credentials.
        </p>
      </div>

      <div className={styles.section}>
        <h2>4. Data Inquiries</h2>
        <p>
          To request updates or deletion of your account information, contact us at{' '}
          <a href="mailto:hello@teepresso.com" style={{ textDecoration: 'underline', color: '#482719' }}>
            hello@teepresso.com
          </a>
          .
        </p>
      </div>
    </LegalShell>
  );
}

export function ContactPage() {
  const { contactPhone } = useStorefront();
  const displayPhone = formatDisplayPhone(contactPhone);
  const telHref = `tel:+${(contactPhone || '919390771123').replace(/\D/g, '')}`;

  return (
    <LegalShell eyebrow="Customer Support" title="Contact Us">
      <div className={styles.contactGrid}>
        <div className={styles.contactBox}>
          <div className={styles.contactLabel}>Registered Business Name</div>
          <div className={styles.contactValue}>Teepresso</div>
        </div>

        <div className={styles.contactBox}>
          <div className={styles.contactLabel}>Registered Address</div>
          <div className={styles.contactValue}>Amberpet, Hyderabad, Telangana, India</div>
        </div>

        <div className={styles.contactBox}>
          <div className={styles.contactLabel}>Support Email</div>
          <div className={styles.contactValue}>
            <a href="mailto:hello@teepresso.com">hello@teepresso.com</a>
          </div>
        </div>

        <div className={styles.contactBox}>
          <div className={styles.contactLabel}>Phone / WhatsApp</div>
          <div className={styles.contactValue}>
            <a href={telHref}>{displayPhone}</a>
          </div>
        </div>
      </div>

      <div className={styles.section}>
        <h2>Support Hours</h2>
        <p>
          Monday to Saturday, 10:00 AM – 7:00 PM IST. Please include your Order ID (for example,{' '}
          <code>TP-2026-XXXX</code>) when emailing or messaging about an existing order.
        </p>
      </div>
    </LegalShell>
  );
}
