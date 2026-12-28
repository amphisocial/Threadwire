import React from "react";

// Threadwire Terms of Service. Shown at threadwire.ai/terms and linked from
// sign-up and invite screens. When this text changes, raise TERMS_VERSION on
// the server so the date each person accepted can be matched to a version.
const UPDATED = "December 28, 2026";

const S = [
  ["Who these terms are between",
    "These terms are an agreement between Threadwire and the company that signs up for Threadwire (the customer), and they also apply to each person who uses Threadwire, whether they are the customer's own staff or someone the customer invites from one of its own customers or partners."],
  ["Accounts",
    "The first person to sign up for a company becomes its administrator. Administrators add, approve, turn off and remove the people in their company and decide what each person can see. Each person keeps their own sign-in private and sets up two-step sign-in with an authenticator app. Tell your administrator, and us, right away if you think someone else has used your account."],
  ["Customer portal",
    "A customer can invite people from its own customers to a customer portal in Threadwire Docs. Portal users see only what the customer shares with their company and can add only the kinds of files the customer allows. The customer is responsible for what it shares and with whom, and can turn off a portal user at any time. Portal users do not count toward the customer's plan."],
  ["Your content",
    "Documents, drawings, data and other content you put into Threadwire remain yours or your customer's. You give Threadwire permission to store, process and display that content only to provide and support the service for you. We do not sell your content. You are responsible for having the right to upload it."],
  ["Acceptable use",
    "Don't use Threadwire to break the law, infringe anyone's rights, upload malware, try to get into accounts or data you aren't allowed to see, or overload or probe the service. We may suspend access that puts the service or other customers at risk."],
  ["Plans, storage and fees",
    "Plans are priced by the number of users in a company, and each plan includes a starting amount of storage. Fees, billing terms and any added storage are set out in the order or plan the customer agrees to. Customer portal users are free."],
  ["Security and privacy",
    "We use industry-standard measures to protect content, including encryption in transit and required two-step sign-in. Our handling of personal information is described in our privacy notice."],
  ["AI features",
    "Some features use AI models to read your documents and suggest answers, details or summaries. Check AI output before relying on it."],
  ["Ending the service",
    "A customer can stop using Threadwire at any time. We may end or suspend an account for a serious breach of these terms. After an account ends, the customer can ask us for an export of its content for a reasonable period, after which we delete it."],
  ["Warranties and liability",
    "Threadwire is provided as is, to the extent the law allows. Each party's total liability under these terms is limited to the fees the customer paid in the twelve months before the claim, except where the law does not allow such a limit."],
  ["Changes",
    "We may update these terms. When we make a material change we will tell administrators and may ask people to accept the new terms the next time they sign in."],
  ["Contact",
    "Questions about these terms can go to the contact form on threadwire.ai."],
];

export default function Terms() {
  return (
    <div style={{ minHeight: "100vh", background: "#F4F6FA", color: "#15222D", fontFamily: "'Inter',system-ui,sans-serif", padding: "40px 20px" }}>
      <div style={{ maxWidth: 760, margin: "0 auto", background: "#fff", border: "1px solid #DCE3EC", borderRadius: 16, padding: "32px 36px" }}>
        <a href="/" style={{ color: "#0B7A6E", fontSize: 13, textDecoration: "none" }}>← Threadwire</a>
        <h1 style={{ fontSize: 28, margin: "14px 0 4px" }}>Terms of Service</h1>
        <div style={{ color: "#47606F", fontSize: 13, marginBottom: 24 }}>Last updated {UPDATED}</div>
        {S.map(([h, t], i) => (
          <section key={h} style={{ marginBottom: 18 }}>
            <h2 style={{ fontSize: 16, margin: "0 0 6px" }}>{i + 1}. {h}</h2>
            <p style={{ fontSize: 14, lineHeight: 1.65, color: "#33485a", margin: 0 }}>{t}</p>
          </section>
        ))}
      </div>
    </div>
  );
}
