
import React, { useEffect, useMemo, useState } from "react";
import { IoClose } from "react-icons/io5";
import {
  FiDownload,
  FiPrinter,
  FiShare2,
  FiRefreshCw,
} from "react-icons/fi";

import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { api } from "../../services/api";

// ==================================================
// HELPERS
// ==================================================

const localToday = () => {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

const money = (value) =>
  Number(value || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const qtyFormat = (value) =>
  value === null || value === undefined
    ? "—"
    : Number(value).toFixed(3);

const dateFormat = (value) => {
  if (!value) return "—";
  const [year, month, day] = value.split("-");
  return `${day}/${month}/${year}`;
};

const balanceText = (amount, side) =>
  `${money(amount)} ${side === "-" ? "" : side || ""}`.trim();

const zeroLedger = {
  opening_balance: "0.00",
  opening_balance_side: "-",
  transactions: [],
  summary: {
    total_quantity_kg: "0.000",
    total_debit: "0.00",
    total_credit: "0.00",
    closing_balance: "0.00",
    closing_balance_side: "-",
    transaction_count: 0,
  },
};

function MetricCard({ label, value, percentage = false }) {
  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-4 sm:p-5">
      <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
        {label}
      </p>

      <p className="mt-2 text-lg font-bold text-gray-900 sm:text-xl">
        {value === undefined || value === null
          ? "—"
          : percentage
          ? `${Number(value).toFixed(2)}%`
          : `₹${money(value)}`}
      </p>
    </div>
  );
}

export default function CustomerPreviewModal({
  isOpen,
  onClose,
  customer,
}) {
  const [detailedCustomer, setDetailedCustomer] =
    useState(null);

  const [loadingCustomer, setLoadingCustomer] =
    useState(false);

  const [ledger, setLedger] = useState(zeroLedger);
  const [loadingLedger, setLoadingLedger] = useState(false);
  const [ledgerError, setLedgerError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  const [dateMode, setDateMode] = useState("range");
  const [singleDate, setSingleDate] = useState(localToday);
  const [fromDate, setFromDate] = useState(
    `${new Date().getFullYear()}-01-01`
  );
  const [toDate, setToDate] = useState(localToday);

  // ==================================================
  // SELECTED DATES
  // ==================================================

  const dates = useMemo(() => {
    if (dateMode === "single") {
      return { from: singleDate, to: singleDate };
    }

    return { from: fromDate, to: toDate };
  }, [dateMode, singleDate, fromDate, toDate]);

  const validDates = Boolean(
    dates.from &&
    dates.to &&
    dates.from <= dates.to
  );

  const dateRangeDays = validDates
    ? (Date.parse(`${dates.to}T00:00:00Z`) -
        Date.parse(`${dates.from}T00:00:00Z`)) /
      86400000
    : 0;

  const rangeTooLong = dateRangeDays > 366;

  // ==================================================
  // FETCH CUSTOMER INFORMATION
  // ==================================================

  useEffect(() => {
    if (!isOpen || !customer?.id) {
      setDetailedCustomer(null);
      return;
    }

    let active = true;

    async function loadCustomer() {
      setLoadingCustomer(true);

      try {
        const [detailsRes, accountsRes] =
          await Promise.all([
            api.get(`/admin/customers/${customer.id}/`),
            api.get("/accounts/customers/"),
          ]);

        if (!active) return;

        const details =
          detailsRes?.data?.customer ??
          detailsRes?.customer ??
          detailsRes?.data ??
          detailsRes;

        const accountsData =
          accountsRes?.data ?? accountsRes;

        const matching = (
          accountsData?.customers || []
        ).find(
          (item) =>
            String(item.id) === String(customer.id)
        );

        setDetailedCustomer({
          ...customer,
          ...(details || {}),
          ...(matching || {}),
        });
      } catch (error) {
        console.error("Customer fetch error:", error);

        if (active) {
          setDetailedCustomer(customer);
        }
      } finally {
        if (active) setLoadingCustomer(false);
      }
    }

    loadCustomer();

    return () => {
      active = false;
    };
  }, [isOpen, customer?.id]);

  // ==================================================
  // FETCH CUSTOMER LEDGER
  // ==================================================

  useEffect(() => {
    if (!isOpen || !customer?.id) return;

    if (!validDates || rangeTooLong) {
      setLedger(zeroLedger);
      setLedgerError("");
      setLoadingLedger(false);
      return;
    }

    let active = true;

    async function loadLedger() {
      setLoadingLedger(true);
      setLedgerError("");
      setLedger(zeroLedger);

      try {
        const params = new URLSearchParams({
          from_date: dates.from,
          to_date: dates.to,
        });

        const response = await api.get(
          `/accounts/customers/${customer.id}/ledger/?${params.toString()}`,
          false
        );

        if (!active) return;

        const result = response?.data ?? response;

        if (
          !result?.success ||
          !Array.isArray(result.transactions)
        ) {
          throw new Error(
            "Unable to load customer ledger."
          );
        }

        setLedger(result);
      } catch (error) {
        if (!active) return;

        console.error("Ledger fetch error:", error);

        setLedgerError(
          "Unable to load Customer Ledger. Check the backend API and date range."
        );
      } finally {
        if (active) setLoadingLedger(false);
      }
    }

    loadLedger();

    return () => {
      active = false;
    };
  }, [
    isOpen,
    customer?.id,
    dates.from,
    dates.to,
    validDates,
    rangeTooLong,
    refreshKey,
  ]);

  if (!isOpen || !customer) return null;

  const displayCustomer = detailedCustomer || customer;

  const score = Number(
    displayCustomer.performance_score ?? 0
  );

  const performanceCategory =
    displayCustomer.performance_category ||
    (score >= 85
      ? "Excellent"
      : score >= 70
      ? "Good"
      : score >= 55
      ? "Watch Carefully"
      : score >= 40
      ? "Reduce Credit"
      : "High Risk");

  const scoreColor =
    score >= 85
      ? "bg-green-50 text-green-700 border-green-200"
      : score >= 70
      ? "bg-blue-50 text-blue-700 border-blue-200"
      : score >= 55
      ? "bg-yellow-50 text-yellow-700 border-yellow-200"
      : "bg-red-50 text-red-700 border-red-200";

  const metrics = [
    {
      label: "Recent Purchases (30 days)",
      value: displayCustomer.recent_purchases,
    },
    {
      label: "Payment Performance",
      value: displayCustomer.payment_performance,
      percentage: true,
    },
    {
      label: "Outstanding Balance",
      value: displayCustomer.outstanding_balance,
    },
    {
      label: "Total Advances",
      value: displayCustomer.total_advances,
    },
    {
      label: "Advance Used",
      value: displayCustomer.total_advance_used,
    },
    {
      label: "Advance Balance",
      value: displayCustomer.advance_balance,
    },
  ];

  const summary = ledger.summary || zeroLedger.summary;
  const transactions = ledger.transactions || [];

  const displayTransactions = (() => {
    const grouped = new Map();

    transactions.forEach((row) => {
      const isPayment =
        row.transaction_type === "invoice_payment" ||
        row.transaction_type === "advance_receipt";

      // Keep purchases and other transactions separate
      if (!isPayment) {
        grouped.set(`single-${row.id}`, { ...row });
        return;
      }

      // Group by DATE + PAYMENT METHOD
      const paymentMethod = String(
        row.particulars || "Other Payment"
      ).trim();

      const date = row.date || "Unknown Date";

      const key = `${date}-${paymentMethod.toLowerCase()}`;

      if (!grouped.has(key)) {
        grouped.set(key, {
          ...row,
          id: key,
          date: date,
          particulars: paymentMethod,
          payment_count: 0,
          debit: 0,
          credit: 0,
          quantity_kg: null,
          rate_per_kg: null,
        });
      }

      const existing = grouped.get(key);

      existing.debit += Number(row.debit || 0);
      existing.credit += Number(row.credit || 0);


      existing.payment_count += 1;

      existing.particulars =
        `${paymentMethod} (${existing.payment_count} times)`;

      // Keep the latest running balance
      existing.balance = row.balance;
      existing.balance_side = row.balance_side;
    });

    return Array.from(grouped.values());
  })();


  const canExport =
    !loadingLedger &&
    !ledgerError &&
    validDates &&
    !rangeTooLong;

  // ==================================================
  // PDF EXPORT — CUSTOMER LEDGER
  // ==================================================

  const handleDownloadPDF = () => {
    if (!canExport) return;

    const doc = new jsPDF({
      orientation: "landscape",
      unit: "mm",
      format: "a4",
    });

    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.text("THOMSON PARTY ACCOUNTS", 14, 16);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);

    doc.text(
      `Customer Ledger: ${dateFormat(dates.from)} to ${dateFormat(dates.to)}`,
      14,
      23
    );

    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);

    const pdfCustomerName =
      displayCustomer.customer_name || "Customer";

    doc.text(pdfCustomerName, 14, 33);

    const rows = [
      [
        dateFormat(dates.from),
        "",
        "Opening Balance",
        "",
        "",
        "",
        "",
        balanceText(
          ledger.opening_balance,
          ledger.opening_balance_side
        ),
      ],
    ];

    displayTransactions.forEach((row) => {
      rows.push([
        dateFormat(row.date),
        row.particulars || "",
        row.quantity_kg !== null
          ? qtyFormat(row.quantity_kg)
          : "",
        row.rate_per_kg !== null
          ? money(row.rate_per_kg)
          : "",
        Number(row.debit) !== 0
          ? money(row.debit)
          : "",
        Number(row.credit) !== 0
          ? money(row.credit)
          : "",
        balanceText(
          row.balance,
          row.balance_side
        ),
      ]);
    });

    rows.push(
      [
        "",
        "",
        "Transactions Total",
        qtyFormat(summary.total_quantity_kg),
        "",
        money(summary.total_debit),
        money(summary.total_credit),
        "",
      ],
      [
        "",
        "",
        "Closing Balance",
        "",
        "",
        "",
        "",
        balanceText(
          summary.closing_balance,
          summary.closing_balance_side
        ),
      ]
    );

    autoTable(doc, {
      startY: 38,

      head: [[
        "Date",
        "Particulars",
        "Qty (kg)",
        "Rate/kg",
        "Debit",
        "Credit",
        "Balance",
      ]],

      body: rows,
      theme: "plain",

      styles: {
        font: "helvetica",
        fontSize: 8,
        cellPadding: 2.5,
        lineColor: [180, 180, 180],
        lineWidth: 0.12,
      },

      headStyles: {
        textColor: [20, 20, 20],
        fontStyle: "bold",
        fillColor: [245, 245, 245],
      },

      columnStyles: {
        0: { cellWidth: 27 },
        1: { cellWidth: "auto" },
        2: { cellWidth: 26, halign: "right" },
        3: { cellWidth: 25, halign: "right" },
        4: { cellWidth: 32, halign: "right" },
        5: { cellWidth: 32, halign: "right" },
        6: { cellWidth: 34, halign: "right" },
      },

      margin: {
        left: 14,
        right: 14,
        bottom: 16,
      },

      didParseCell: (data) => {
        if (data.section !== "body") return;

        const index = data.row.index;

        // Opening balance
        if (index === 0) {
          data.cell.styles.fillColor = [
            245, 247, 250
          ];
          data.cell.styles.fontStyle = "bold";
        }

        // Transaction totals and closing balance
        if (index >= rows.length - 2) {
          data.cell.styles.fontStyle = "bold";
          data.cell.styles.fillColor = [
            225, 237, 255
          ];
        }

        // Credit values highlighted
        if (
          index > 0 &&
          index < rows.length - 2 &&
          data.column.index === 6
        ) {
          data.cell.styles.textColor = [
            20, 125, 65
          ];
        }
      },
    });

    const pageCount =
      doc.internal.getNumberOfPages();

    for (let page = 1; page <= pageCount; page++) {
      doc.setPage(page);
      doc.setFontSize(9);
      doc.setTextColor(110);

      doc.text(
        `Page ${page} of ${pageCount}`,
        doc.internal.pageSize.getWidth() - 14,
        doc.internal.pageSize.getHeight() - 8,
        { align: "right" }
      );
    }

    doc.save(
      `Customer_Ledger_${customer.id}_${dates.from}_to_${dates.to}.pdf`
    );
  };

  // ==================================================
  // PRINT
  // ==================================================

  const handlePrint = () => {
    if (!canExport) return;
    window.print();
  };

  // ==================================================
  // SHARE
  // ==================================================

  const handleShare = async () => {
    if (!canExport) return;

    const text = [
      "THOMSON PARTY ACCOUNTS",
      `Customer: ${displayCustomer.customer_name}`,
      `Period: ${dates.from} to ${dates.to}`,
      `Opening: Rs. ${balanceText(
        ledger.opening_balance,
        ledger.opening_balance_side
      )}`,
      `Total Debit: Rs. ${money(summary.total_debit)}`,
      `Total Credit: Rs. ${money(summary.total_credit)}`,
      `Closing: Rs. ${balanceText(
        summary.closing_balance,
        summary.closing_balance_side
      )}`,
    ].join("\n");

    try {
      if (navigator.share) {
        await navigator.share({
          title: "Customer Ledger",
          text,
        });
      } else {
        await navigator.clipboard.writeText(text);
        alert("Customer ledger summary copied!");
      }
    } catch (error) {
      if (error.name !== "AbortError") {
        console.error("Share error:", error);
      }
    }
  };

  // ==================================================
  // LEDGER UI
  // ==================================================

  return (
    <>
      <style>
        {`
          @media print {
            @page {
              size: A4 landscape;
              margin: 12mm;
            }

            body * {
              visibility: hidden !important;
            }

            #customer-ledger-print,
            #customer-ledger-print * {
              visibility: visible !important;
            }

            #customer-ledger-print {
              position: absolute !important;
              left: 0 !important;
              top: 0 !important;
              width: 100% !important;
              max-height: none !important;
              overflow: visible !important;
              box-shadow: none !important;
              border: none !important;
            }

            .ledger-no-print {
              display: none !important;
            }

            .ledger-scroll {
              overflow: visible !important;
            }

            .ledger-table {
              min-width: 100% !important;
              font-size: 10px !important;
            }

            thead {
              display: table-header-group;
            }

            tr {
              break-inside: avoid;
            }
          }
        `}
      </style>

      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-2 backdrop-blur-sm sm:p-4">
        <div
          id="customer-ledger-print"
          className="relative max-h-[94vh] w-full max-w-6xl overflow-y-auto rounded-2xl bg-white shadow-2xl sm:rounded-3xl"
        >
          {/* Header */}
          <div className="ledger-no-print sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 bg-white px-4 py-4 sm:px-7">
            <h2 className="text-xl font-bold text-gray-900 sm:text-2xl">
              Customer Details
            </h2>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadPDF}
                disabled={!canExport}
                className="flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-sm font-medium hover:bg-gray-50 disabled:opacity-40"
              >
                <FiDownload />
                PDF
              </button>

              <button
                type="button"
                onClick={handlePrint}
                disabled={!canExport}
                className="flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-sm font-medium hover:bg-gray-50 disabled:opacity-40"
              >
                <FiPrinter />
                Print
              </button>

              <button
                type="button"
                onClick={handleShare}
                disabled={!canExport}
                className="flex items-center gap-2 rounded-lg bg-green-50 px-3 py-2 text-sm font-medium text-green-700 hover:bg-green-100 disabled:opacity-40"
              >
                <FiShare2 />
                Share
              </button>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close customer details"
                className="rounded-lg p-2 text-gray-500 hover:bg-gray-100"
              >
                <IoClose size={24} />
              </button>
            </div>
          </div>

          <div className="space-y-6 p-4 sm:p-7">

            {/* Existing customer information */}
            <div className="ledger-no-print rounded-2xl bg-[#F8F9FB] p-5 sm:p-6">
              {loadingCustomer ? (
                <p className="text-sm text-gray-500">
                  Loading customer information...
                </p>
              ) : (
                <>
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <h3 className="text-xl font-bold text-gray-900">
                        {displayCustomer.customer_name || "N/A"}
                      </h3>

                      <p className="mt-1 text-sm text-gray-600">
                        {displayCustomer.company_name || "N/A"}
                      </p>

                      <p className="text-sm text-gray-600">
                        {displayCustomer.address || "No Address"}
                      </p>

                      <p className="mt-1 text-sm text-gray-600">
                        {displayCustomer.phone || "N/A"}
                        {" | "}
                        {displayCustomer.email || "N/A"}
                      </p>

                      <p className="text-sm text-gray-600">
                        GST: {displayCustomer.gst_number || "N/A"}
                      </p>
                    </div>

                    <div className="text-left sm:text-right">
                      <p className="text-xs font-semibold uppercase text-gray-500">
                        Performance Score
                      </p>

                      <div
                        className={`mt-2 inline-flex rounded-lg border px-4 py-2 font-bold ${scoreColor}`}
                      >
                        {score}/100
                      </div>

                      <p className="mt-2 text-xs font-semibold text-gray-600">
                        {performanceCategory}
                      </p>
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Existing financial overview */}
            <div className="ledger-no-print grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {metrics.map((metric) => (
                <MetricCard
                  key={metric.label}
                  {...metric}
                />
              ))}
            </div>

            {/* Ledger */}
            <div className="overflow-hidden rounded-2xl border border-gray-200">

              <div className="ledger-no-print space-y-4 border-b border-gray-200 bg-[#F8F9FB] p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-bold text-gray-900">
                      Customer Ledger
                    </h3>

                    <p className="mt-1 text-xs text-gray-500">
                      Debit, Credit and Running Balance
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      setRefreshKey((value) => value + 1)
                    }
                    className="flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
                  >
                    <FiRefreshCw />
                    Refresh
                  </button>
                </div>

                <div className="flex flex-wrap gap-2">
                  {[
                    ["single", "Single Date"],
                    ["range", "Date Range"],
                  ].map(([value, label]) => (
                    <button
                      type="button"
                      key={value}
                      onClick={() => setDateMode(value)}
                      className={`rounded-lg px-4 py-2 text-sm font-semibold ${
                        dateMode === value
                          ? "bg-[#4B5EAA] text-white"
                          : "bg-white text-gray-600"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {dateMode === "single" ? (
                  <div className="max-w-xs">
                    <label className="mb-1 block text-xs font-semibold text-gray-600">
                      Select Date
                    </label>

                    <input
                      type="date"
                      value={singleDate}
                      onChange={(e) =>
                        setSingleDate(e.target.value)
                      }
                      className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm"
                    />
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-gray-600">
                        From Date
                      </label>

                      <input
                        type="date"
                        value={fromDate}
                        max={toDate || undefined}
                        onChange={(e) =>
                          setFromDate(e.target.value)
                        }
                        className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-semibold text-gray-600">
                        To Date
                      </label>

                      <input
                        type="date"
                        value={toDate}
                        min={fromDate || undefined}
                        onChange={(e) =>
                          setToDate(e.target.value)
                        }
                        className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm"
                      />
                    </div>
                  </div>
                )}

                {!validDates && (
                  <p className="text-sm text-red-600">
                    Select a valid date range.
                  </p>
                )}

                {rangeTooLong && (
                  <p className="text-sm text-red-600">
                    Maximum date range is 366 days.
                  </p>
                )}
              </div>

              {/* Printed ledger heading */}
              <div className="px-4 pb-3 pt-5 sm:px-6">
                <h3 className="text-sm font-bold text-gray-900">
                  THOMSON PARTY ACCOUNTS
                </h3>

                <p className="mt-1 text-xs text-gray-600">
                  Ledger for the period{" "}
                  {dateFormat(dates.from)} to{" "}
                  {dateFormat(dates.to)}
                </p>

                <p className="mt-3 text-sm font-bold text-gray-900 underline">
                  {displayCustomer.customer_name}
                </p>
              </div>

              {loadingLedger ? (
                <div className="px-4 py-12 text-center text-gray-500">
                  Loading customer ledger...
                </div>
              ) : ledgerError ? (
                <div
                  role="alert"
                  className="px-4 py-12 text-center text-red-600"
                >
                  {ledgerError}
                </div>
              ) : (
                <div className="ledger-scroll overflow-x-auto">
                  <table className="ledger-table w-full min-w-[1050px] border-collapse text-left text-xs sm:text-sm">
                    <thead className="border-y-2 border-gray-300 bg-gray-50 text-xs font-bold text-gray-600">
                      <tr>
                        <th className="px-3 py-3">Date</th>
                        <th className="px-3 py-3">Particulars</th>
                        <th className="px-3 py-3 text-right">Qty (kg)</th>
                        <th className="px-3 py-3 text-right">Rate/kg</th>
                        <th className="px-3 py-3 text-right">Debit</th>
                        <th className="px-3 py-3 text-right">Credit</th>
                        <th className="px-3 py-3 text-right">Balance</th>
                      </tr>
                    </thead>

                    <tbody className="divide-y divide-gray-100">
                      {/* Opening balance */}
                      <tr className="bg-gray-50 font-semibold">
                        <td className="px-3 py-3">
                          {dateFormat(dates.from)}
                        </td>
                        <td />
                        <td className="px-3 py-3">
                          Opening Balance
                        </td>
                        <td />
                        <td />
                        <td />
                        <td />
                        <td className="px-3 py-3 text-right">
                          {balanceText(
                            ledger.opening_balance,
                            ledger.opening_balance_side
                          )}
                        </td>
                      </tr>

                      {displayTransactions.map((row, index) => (
                        
                        <tr
                          key={row.id || index}
                          className="hover:bg-gray-50"
                        >
                          <td className="whitespace-nowrap px-3 py-3">
                              {dateFormat(row.date)}
                          </td>

                          <td className="px-3 py-3 font-medium">
                            {row.particulars}
                          </td>

                          <td className="px-3 py-3 text-right">
                            {row.quantity_kg !== null
                              ? qtyFormat(row.quantity_kg)
                              : "—"}
                          </td>

                          <td className="px-3 py-3 text-right">
                            {row.rate_per_kg !== null
                              ? money(row.rate_per_kg)
                              : "—"}
                          </td>

                          <td className="px-3 py-3 text-right font-semibold text-gray-900">
                            {Number(row.debit)
                              ? `₹${money(row.debit)}`
                              : "—"}
                          </td>

                          <td className="px-3 py-3 text-right font-semibold text-green-700">
                            {Number(row.credit)
                              ? `₹${money(row.credit)}`
                              : "—"}
                          </td>

                          <td className={`whitespace-nowrap px-3 py-3 text-right font-bold ${
                            row.balance_side === "CR"
                              ? "text-green-700"
                              : "text-gray-900"
                          }`}>
                            ₹{balanceText(
                              row.balance,
                              row.balance_side
                            )}
                          </td>
                        </tr>
                      ))}

                      {displayTransactions.length === 0 && (
                        <tr>
                          <td
                            colSpan={7}
                            className="px-4 py-6 text-center text-gray-500"
                          >
                            No transactions in selected period.
                          </td>
                        </tr>
                      )}
                    </tbody>

                    <tfoot className="border-t-2 border-gray-300 font-bold">
                      <tr className="bg-gray-50">
                        <td />
                        <td />
                        <td className="px-3 py-3">
                          Transactions Total
                        </td>

                        <td className="px-3 py-3 text-right">
                          {qtyFormat(
                            summary.total_quantity_kg
                          )}
                        </td>

                        <td />

                        <td className="px-3 py-3 text-right">
                          ₹{money(summary.total_debit)}
                        </td>

                        <td className="px-3 py-3 text-right">
                          ₹{money(summary.total_credit)}
                        </td>

                        <td />
                      </tr>

                      <tr className="border-t border-gray-300 bg-blue-50 text-blue-900">
                        <td />
                        <td />
                        <td className="px-3 py-4">
                          Closing Balance
                        </td>
                        <td />
                        <td />
                        <td />
                        <td />

                        <td className="px-3 py-4 text-right">
                          ₹{balanceText(
                            summary.closing_balance,
                            summary.closing_balance_side
                          )}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </div>

            <p className="ledger-no-print text-xs text-gray-500">
              Debit = Purchase amount. Credit = Payment
              received or advance received. Running balance
              updates after each transaction. Positive
              balance is DR; negative balance is CR.
            </p>
          </div>
        </div>
      </div>
    </>
  );
}
