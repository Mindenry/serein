<script setup lang="ts">
useHead({ title: 'Studio policies' });
useSeoMeta({ description: 'SEREIN studio policies for bookings, deposits, delivery, returns, membership points and privacy in this demonstration build.' });
</script>

<template>
  <div>
    <section class="page-hero">
      <div class="wrap page-hero-grid" data-reveal>
        <div>
          <nav class="breadcrumbs" aria-label="Breadcrumbs">
            <NuxtLink to="/">Home</NuxtLink><UiIcon name="chevron-right" :size="11" /><span aria-current="page">Policies</span>
          </nav>
          <span class="eyebrow" style="margin-top: 22px">The practical details</span>
          <h1>Studio policies, plainly written.</h1>
        </div>
        <p class="lead">A demonstration build cannot replace real legal terms, but these are the rules the application actually follows for bookings, orders, payments and points.</p>
      </div>
    </section>

    <section class="section-tight">
      <div class="wrap-narrow prose" data-reveal>
        <div class="notice" style="margin-bottom: 26px">
          <UiIcon name="info" :size="18" style="flex-shrink: 0; margin-top: 2px" />
          <span><strong>Demonstration build.</strong> All payments, customers and reviews are synthetic. Payments use a sandbox provider and never move real money. Replace these policies with reviewed legal terms before launching commercially.</span>
        </div>

        <h2>Bookings and holds</h2>
        <p>When you choose a time, the studio holds that practitioner's slot for you for 10 minutes. The hold expires automatically if you do not confirm the appointment within that window. Availability is checked again on the server when the hold is created and when the appointment is confirmed, so two guests cannot reserve the same practitioner at overlapping times.</p>

        <h2>Deposits and payment windows</h2>
        <p>Most treatments require a deposit, shown on the treatment page and at review. If a treatment has no deposit configured, the full price is paid online. After you confirm an appointment, the deposit payment is due within 30 minutes; the appointment is held as “Pending payment” until then. If no slip is submitted in time, the appointment expires and the slot is released. If a slip has been submitted and is awaiting staff review, the appointment will not expire while staff decide.</p>
        <p>Deposits are approved or rejected by staff after reviewing the submitted slip or reference. A rejected slip can be corrected and resubmitted once before the payment window closes. The remaining treatment balance is settled at the studio after your service; it is not collected online in this release.</p>

        <h2>Rescheduling and cancellations</h2>
        <p>You can reschedule or cancel an appointment from your account while it is Pending payment, Pending confirmation or Confirmed. Rescheduling checks the new time against the practitioner's rota, breaks, leave, existing appointments and active holds, and moves the appointment only if the slot is free. Cancelling frees the slot immediately and invalidates any payment that has not yet been approved. If you have already paid a deposit, our team records a sandbox refund from the Payments module.</p>

        <h2>Orders and stock</h2>
        <p>Placing an order reserves its stock. Reserved units reduce the quantity available to other shoppers immediately, but only leave physical stock when the payment is approved. If an unpaid order is cancelled, the reservation is released. If the full order is refunded after payment, the order is marked refunded and loyalty points earned on it are reversed. Orders become Paid only when a staff member approves the submitted payment; staff cannot mark an unsubmitted payment as received.</p>

        <h2>Delivery and pickup</h2>
        <p>Standard delivery is ฿60 and is complimentary on orders over ฿1,500. Store pickup from Sukhumvit Soi 31 is free. We prepare orders within one working day. Unopened products can be returned within seven days by arrangement with the studio; opened skincare cannot be returned unless faulty. These terms are demonstration defaults.</p>

        <h2>Membership and rewards</h2>
        <p>Members earn 1 point for every ฿100 of a completed order total (after discounts and including shipping). Points are credited only when an order is marked Completed. Cancelled, unpaid and refunded orders do not earn points, and duplicate earning is blocked. Points expire after 365 days under the default policy. Reward redemptions deduct points immediately and issue a single-use coupon code that expires after the reward's validity period; if an order or appointment using a reward coupon is cancelled before payment, the reward is returned to your account.</p>
        <p>Members can redeem rewards from the Membership page. Points balances cannot go negative and concurrent redemptions are processed one at a time.</p>

        <h2>Privacy and data</h2>
        <p>This demo stores the information you enter (account details, addresses, orders, bookings, uploaded sample slips and contact messages) in its own PostgreSQL database. Passwords are hashed with Argon2id. Session cookies are httpOnly and state-changing requests require a CSRF token. Uploaded slips are served only to the customer who owns the payment and to authorised studio staff. Do not upload real bank slips or sensitive documents to this demonstration.</p>

        <h2>Contact</h2>
        <p>Questions about these policies can be sent through the <NuxtLink to="/contact" style="text-decoration: underline; text-underline-offset: 3px">contact page</NuxtLink>.</p>
      </div>
    </section>
  </div>
</template>
