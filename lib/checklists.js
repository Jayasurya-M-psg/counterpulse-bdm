'use strict';

/**
 * Type-specific counter conversation checklists.
 * Hard rule from brief: "Never more than five things, because a BDM who is on
 * the road all day will not work through more than that."
 */

const CHECKLISTS = {
  'Premium Reseller': {
    label: 'Premium Reseller',
    shortCode: 'PR',
    focus: 'Flagship mix, demo experience & allocation protection',
    items: [
      {
        id: 'pr_billing_review',
        title: 'Compare vs last month billing',
        prompt: 'Walk through MoM units, value, and ASP shift with the owner.',
        category: 'Performance',
        inputType: 'none',
      },
      {
        id: 'pr_display_demo',
        title: 'Demo table & Apple branding check',
        prompt: 'Confirm live demo units powered on, priced, and fixture clean.',
        category: 'Execution',
        inputType: 'choice',
        options: ['Compliant', 'Needs fix', 'Missing unit'],
      },
      {
        id: 'pr_blocker',
        title: 'Find main sell-through blocker',
        prompt: 'What is holding back Pro / higher-storage conversion this month?',
        category: 'Diagnosis',
        inputType: 'choice',
        options: ['None', 'Margin/scheme', 'Stock wait', 'EMI/finance', 'Local pricing'],
      },
      {
        id: 'pr_collection',
        title: 'Confirm credit & overdue clearance',
        prompt: 'Lock promised collection amount and clearance date if credit applies.',
        category: 'Collection',
        inputType: 'amount_date',
      },
      {
        id: 'pr_next_order',
        title: 'Lock next allocation order',
        prompt: 'Capture target iPhone units and estimated value for next dispatch.',
        category: 'Order',
        inputType: 'units_value',
      },
    ],
  },

  'Mobile Specialist': {
    label: 'Mobile Specialist',
    shortCode: 'MS',
    focus: 'Shelf share, finance attach & replenishment rhythm',
    items: [
      {
        id: 'ms_billing_review',
        title: 'Review MoM units & revenue gap',
        prompt: 'Show last month vs this month units and flag any drop ≥30%.',
        category: 'Performance',
        inputType: 'none',
      },
      {
        id: 'ms_shelf_share',
        title: 'Check shelf share vs rivals',
        prompt: 'Verify iPhone stock visibility and counter talk-up priority.',
        category: 'Execution',
        inputType: 'choice',
        options: ['Strong display', 'Display not as per norms', 'Low stock'],
      },
      {
        id: 'ms_blocker',
        title: 'Agree blocker & support action',
        prompt: 'Identify the single biggest friction (finance, margin, delivery, scheme).',
        category: 'Diagnosis',
        inputType: 'choice',
        options: ['None', 'Asked for better margin', 'Finance/EMI issue', 'Stock delay', 'Scheme clarity'],
      },
      {
        id: 'ms_collection',
        title: 'Settle dues / payment promise',
        prompt: 'Confirm COD readiness or overdue invoice clearance date.',
        category: 'Collection',
        inputType: 'amount_date',
      },
      {
        id: 'ms_next_order',
        title: 'Capture next replenishment order',
        prompt: 'Confirm exact unit commitment before leaving the counter.',
        category: 'Order',
        inputType: 'units_value',
      },
    ],
  },

  'General Trade': {
    label: 'General Trade',
    shortCode: 'GT',
    focus: 'Simple reactivation, cash cycle & steady monthly billing',
    items: [
      {
        id: 'gt_billing_review',
        title: 'Share last month billing snapshot',
        prompt: 'Keep it crisp: last billed month, units, and drop/growth vs average.',
        category: 'Performance',
        inputType: 'none',
      },
      {
        id: 'gt_stock_check',
        title: 'Counter stock & price check',
        prompt: 'Confirm boxed stock available and no grey-market undercut issue.',
        category: 'Execution',
        inputType: 'choice',
        options: ['Stock displayed', 'Out of stock', 'Undercut by rival'],
      },
      {
        id: 'gt_blocker',
        title: 'Work out what is holding orders',
        prompt: 'Why did they pause or cut volume? Record one clear reason.',
        category: 'Diagnosis',
        inputType: 'choice',
        options: ['None', 'Margin/price gap', 'Slow walk-ins', 'Credit limit', 'Pending complaint'],
      },
      {
        id: 'gt_collection',
        title: 'Collect pending / verify COD',
        prompt: 'Record amount collected today or next promised payment date.',
        category: 'Collection',
        inputType: 'amount_date',
      },
      {
        id: 'gt_next_order',
        title: 'Confirm next order / follow-up',
        prompt: 'Book units now or lock the exact follow-up date.',
        category: 'Order',
        inputType: 'units_value',
      },
    ],
  },

  'Multi-Yard': {
    label: 'Multi-Yard',
    shortCode: 'MY',
    focus: 'Branch-level balance, slab schemes & consolidated dues',
    items: [
      {
        id: 'my_billing_review',
        title: 'Consolidated billing vs last month',
        prompt: 'Check total pull across yards and spot any silent branch.',
        category: 'Performance',
        inputType: 'none',
      },
      {
        id: 'my_yard_balance',
        title: 'Audit branch stock imbalance',
        prompt: 'Verify fast-moving SKUs are not stuck in one yard.',
        category: 'Execution',
        inputType: 'choice',
        options: ['Balanced', 'Transfer needed', 'Yard stockout'],
      },
      {
        id: 'my_scheme_blocker',
        title: 'Slab scheme & margin alignment',
        prompt: 'Check next volume slab gap and any commercial dispute.',
        category: 'Diagnosis',
        inputType: 'choice',
        options: ['On track', 'Asked for better margin', 'Slab dispute', 'Logistics delay'],
      },
      {
        id: 'my_collection',
        title: 'Consolidated aging & dues check',
        prompt: 'Confirm oldest invoice cleared and total payment commitment.',
        category: 'Collection',
        inputType: 'amount_date',
      },
      {
        id: 'my_next_order',
        title: 'Lock consolidated PO commitment',
        prompt: 'Capture multi-yard unit total and expected billing value.',
        category: 'Order',
        inputType: 'units_value',
      },
    ],
  },
};

// Runtime guardrail enforcing the brief's "never more than five things" rule.
for (const [type, cfg] of Object.entries(CHECKLISTS)) {
  if (!cfg.items || cfg.items.length > 5) {
    throw new Error(`Checklist for "${type}" violates max-5 items rule (${cfg.items?.length})`);
  }
}

function getChecklistForType(outletType) {
  return CHECKLISTS[outletType] || CHECKLISTS['General Trade'];
}

module.exports = { CHECKLISTS, getChecklistForType };
