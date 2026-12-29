// Booking lookup and save. The database key lives only in the Netlify
// environment variable AIRTABLE_TOKEN and is never sent to the browser.
const URL_ = 'https://api.airtable.com/v0/appL7Qz9hxgVi6bxk/Bookings';
const PLANS = {
  'Starter ($97/mo - 3 days, 1 Fri/Sat)': 3,
  'Pro ($297/mo - 8 days, 3 Fri/Sat)': 8
};
const EMAIL = /^[^\s"\\@]+@[^\s"\\@]+\.[^\s"\\@]+$/;

const reply = (statusCode, body) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  body: JSON.stringify(body)
});
const text = (v, max) => String(v == null ? '' : v).slice(0, max);
const splitDates = v => String(v || '').split(/,(?= *[A-Z])/).map(d => d.trim()).filter(Boolean);
// The Bookings table has no weekend column, so Fridays and Saturdays are counted from the dates.
const weekendCount = dates => dates.filter(d => [5, 6].includes(new Date(d).getDay())).length;
const monthNow = () => new Date().toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'America/New_York' });

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return reply(405, { error: 'Method not allowed' });
  const token = process.env.AIRTABLE_TOKEN;
  if (!token) return reply(503, { error: 'Bookings are not set up yet' });

  let input;
  try { input = JSON.parse(event.body || '{}') || {}; } catch (e) { return reply(400, { error: 'Bad request' }); }
  const src = input.action === 'save' ? (input.fields || {}) : input;
  const email = text(input.action === 'save' ? src['Email'] : src.email, 254).trim();
  const plan = input.action === 'save' ? src['Plan'] : src.plan;
  if (!EMAIL.test(email) || !Object.prototype.hasOwnProperty.call(PLANS, plan)) return reply(400, { error: 'Bad request' });
  const auth = { Authorization: 'Bearer ' + token };

  try {
    if (input.action === 'lookup') {
      const formula = 'AND({Email}="' + email + '",{Month}="' + monthNow() + '",{Plan}="' + plan + '")';
      const res = await fetch(URL_ + '?filterByFormula=' + encodeURIComponent(formula), { headers: auth });
      if (!res.ok) { console.error('Airtable lookup failed', res.status); return reply(502, { error: 'Lookup failed' }); }
      const out = { daysUsed: 0, weekendUsed: 0, bookedDates: [] };
      for (const r of (await res.json()).records || []) {
        out.daysUsed += r.fields['Days Used'] || 0;
        out.bookedDates.push(...splitDates(r.fields['Dates Booked']));
      }
      out.weekendUsed = weekendCount(out.bookedDates);
      return reply(200, out);
    }

    if (input.action === 'save') {
      const days = src['Days Used'], weekend = src['Weekend Days'];
      if (!Number.isInteger(days) || days < 1 || days > PLANS[plan] ||
          !Number.isInteger(weekend) || weekend < 0 || weekend > days) return reply(400, { error: 'Bad request' });
      const fields = {
        'Member Name': text(src['Member Name'], 200),
        'Email': email,
        'Phone': text(src['Phone'], 40),
        'Plan': plan,
        'Location': text(src['Location'], 100),
        'Dates Booked': text(src['Dates Booked'], 500),
        'Month': monthNow(),
        'Days Used': days,
        'Confirmation #': text(src['Confirmation #'], 20),
        'Submitted': new Date().toLocaleString('en-US', { timeZone: 'America/New_York' })
      };
      const res = await fetch(URL_, {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields })
      });
      if (!res.ok) { console.error('Airtable save failed', res.status); return reply(502, { error: 'Save failed' }); }
      return reply(200, { saved: true });
    }

    return reply(400, { error: 'Bad request' });
  } catch (e) {
    console.error('Bookings error', e.message);
    return reply(502, { error: 'Bookings unavailable' });
  }
};
