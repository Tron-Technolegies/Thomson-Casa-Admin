
import React, { useEffect, useMemo, useState } from "react";
import {
  FiDownload,
  FiRefreshCw,
  FiSearch,
} from "react-icons/fi";

import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";

import { api } from "../../services/api";

const todayLocal = () => {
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

const PAYMENT_METHODS = [
  "All",
  "Cash",
  "Bank Transfer",
  "UPI",
  "Cheque",
  "Other",
];

const METHOD_STYLES = {
  Cash: "bg-green-100 text-green-700",
  "Bank Transfer": "bg-blue-100 text-blue-700",
  UPI: "bg-purple-100 text-purple-700",
  Cheque: "bg-yellow-100 text-yellow-700",
  Other: "bg-gray-100 text-gray-700",
};

const toCents = (amount) =>
  Math.round(Number(amount || 0) * 100);

const fromCents = (cents) => cents / 100;

const dateLabel = (date) => {
  if (!date) return "";
  const [year, month, day] = date.split("-");
  return `${day}-${month}-${year}`;
};

function StatCard({ title, value, color }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm sm:p-5">
      <p className="text-xs font-bold uppercase text-gray-400">
        {title}
      </p>
      <p
        className={`mt-4 break-words text-xl font-bold sm:text-2xl ${color}`}
      >
        ₹{money(value)}
      </p>
    </div>
  );
}

export default function ReceiptPaymentReport() {
  const [dateMode, setDateMode] = useState("single");
  const [singleDate, setSingleDate] = useState(todayLocal);
  const [fromDate, setFromDate] = useState(todayLocal);
  const [toDate, setToDate] = useState(todayLocal);

  const [search, setSearch] = useState("");
  const [method, setMethod] = useState("All");
  const [sortBy, setSortBy] = useState("newest");

  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  const [currentPage, setCurrentPage] = useState(1);
  const perPage = 15;

  // Date mode determines the exact API date range.
  const selectedDates = useMemo(() => {
    if (dateMode === "today") {
      const today = todayLocal();
      return { from: today, to: today };
    }

    if (dateMode === "single") {
      return {
        from: singleDate,
        to: singleDate,
      };
    }

    return {
      from: fromDate,
      to: toDate,
    };
  }, [dateMode, singleDate, fromDate, toDate]);

  const validDates = Boolean(
    selectedDates.from &&
    selectedDates.to &&
    selectedDates.from <= selectedDates.to
  );

  const rangeTooLong = validDates && (
    (new Date(`${selectedDates.to}T00:00:00`) -
      new Date(`${selectedDates.from}T00:00:00`)) /
      86400000 > 366
  );

  // Fetch fresh records whenever date changes.
  useEffect(() => {
    if (!validDates || rangeTooLong) {
      setTransactions([]);
      setError("");
      setLoading(false);
      return;
    }

    let active = true;

    const fetchReport = async () => {
      setLoading(true);
      setError("");
      setTransactions([]);

      try {
        const params = new URLSearchParams({
          from_date: selectedDates.from,
          to_date: selectedDates.to,
        });

        const res = await api.get(
          `/accounts/reports/receipt-payment/?${params.toString()}`,
          false
        );

        if (!active) return;

        if (
          !res?.success ||
          !Array.isArray(res.transactions)
        ) {
          throw new Error(
            res?.message || "Invalid report response."
          );
        }

        setTransactions(res.transactions);
      } catch (err) {
        if (!active) return;

        console.error("Receipt & Payment error:", err);

        setError(
          err?.message || "Failed to load report."
        );
        setTransactions([]);
      } finally {
        if (active) setLoading(false);
      }
    };

    fetchReport();

    return () => {
      active = false;
    };
  }, [
    selectedDates.from,
    selectedDates.to,
    validDates,
    rangeTooLong,
    refreshKey,
  ]);

  // Search and method filters apply to all records.
  const filteredRows = useMemo(() => {
    const query = search.trim().toLowerCase();

    return transactions.filter((row) => {
      const customer = String(
        row.customer_name || ""
      ).toLowerCase();

      const code = String(row.customer_id ?? "");
      const reference = String(
        row.reference || ""
      ).toLowerCase();

      const matchesSearch =
        !query ||
        customer.includes(query) ||
        code.includes(query) ||
        reference.includes(query);

      const matchesMethod =
        method === "All" ||
        row.payment_method === method;

      return matchesSearch && matchesMethod;
    });
  }, [transactions, search, method]);

  const sortedRows = useMemo(() => {
    const rows = [...filteredRows];

    rows.sort((a, b) => {
      switch (sortBy) {
        case "oldest":
          return (
            new Date(a.created_at) -
            new Date(b.created_at)
          );

        case "az":
          return String(a.customer_name || "")
            .localeCompare(
              String(b.customer_name || ""),
              "en",
              { sensitivity: "base" }
            );

        case "za":
          return String(b.customer_name || "")
            .localeCompare(
              String(a.customer_name || ""),
              "en",
              { sensitivity: "base" }
            );

        case "amount_high":
          return (
            Number(b.receipt_amount || 0) -
            Number(a.receipt_amount || 0)
          );

        case "amount_low":
          return (
            Number(a.receipt_amount || 0) -
            Number(b.receipt_amount || 0)
          );

        default:
          return (
            new Date(b.created_at) -
            new Date(a.created_at)
          );
      }
    });

    return rows;
  }, [filteredRows, sortBy]);

  // All totals use filtered records, not one page.
  const totals = useMemo(() => {
    const cents = {
      cash: 0,
      bank: 0,
      upi: 0,
      cheque: 0,
      other: 0,
      receipt: 0,
      payment: 0,
    };

    filteredRows.forEach((row) => {
      const receipt = toCents(row.receipt_amount);
      const payment = toCents(row.payment_amount);

      cents.receipt += receipt;
      cents.payment += payment;

      switch (row.payment_method) {
        case "Cash":
          cents.cash += receipt;
          break;
        case "Bank Transfer":
          cents.bank += receipt;
          break;
        case "UPI":
          cents.upi += receipt;
          break;
        case "Cheque":
          cents.cheque += receipt;
          break;
        default:
          cents.other += receipt;
      }
    });

    return Object.fromEntries(
      Object.entries(cents).map(([key, value]) => [
        key,
        fromCents(value),
      ])
    );
  }, [filteredRows]);

  useEffect(() => {
    setCurrentPage(1);
  }, [
    search,
    method,
    sortBy,
    selectedDates.from,
    selectedDates.to,
  ]);

  const totalPages = Math.max(
    1,
    Math.ceil(sortedRows.length / perPage)
  );

  const safePage = Math.min(
    currentPage,
    totalPages
  );

  const pageRows = sortedRows.slice(
    (safePage - 1) * perPage,
    safePage * perPage
  );

  const clearFilters = () => {
    const today = todayLocal();
    setDateMode("single");
    setSingleDate(today);
    setFromDate(today);
    setToDate(today);
    setSearch("");
    setMethod("All");
    setSortBy("newest");
  };

  // =================================================
  // PDF EXPORT
  // Includes ALL filtered/sorted records and totals.
  // =================================================

  const downloadPDF = () => {
    if (
      loading ||
      error ||
      !validDates ||
      rangeTooLong ||
      !sortedRows.length
    ) return;

    const doc = new jsPDF({
      orientation: "landscape",
      unit: "mm",
      format: "a4",
    });

    doc.setFont("helvetica", "bold");
    doc.setFontSize(15);
    doc.setTextColor(45, 65, 110);
    doc.text("THOMSON PARTY ACCOUNTS", 14, 16);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(55, 55, 55);
    doc.text("Receipt & Payment Report", 14, 23);

    doc.text(
      `Date: ${dateLabel(selectedDates.from)} to ${dateLabel(selectedDates.to)}`,
      14,
      29
    );

    doc.text(
      `Method: ${method} | Transactions: ${sortedRows.length}`,
      14,
      35
    );


    const pdfRows = sortedRows.map((row) => [
    String(row.customer_id ?? ""),
    String(row.customer_name || ""),
    dateLabel(row.date),
    String(row.payment_method || ""),
    money(row.receipt_amount),
    Number(row.payment_amount || 0)
        ? money(row.payment_amount)
        : "-",
    ]);

    // Separate totals at the bottom
    pdfRows.push(
    ["", "CASH TOTAL", "", "", money(totals.cash), ""],
    ["", "BANK TRANSFER TOTAL", "", "", money(totals.bank), ""],
    ["", "UPI TOTAL", "", "", money(totals.upi), ""],
    ["", "CHEQUE TOTAL", "", "", money(totals.cheque), ""]
    );

    if (totals.other > 0) {
    pdfRows.push([
        "", "OTHER TOTAL", "", "",
        money(totals.other), ""
    ]);
    }

    pdfRows.push([
    "",
    "GRAND TOTAL",
    "",
    "",
    money(totals.receipt),
    money(totals.payment),
    ]);


    autoTable(doc, {
      startY: 41,
    head: [[
    "Code",
    "Customer",
    "Date",
    "Method",
    "Receipt (Rs.)",
    "Payment (Rs.)",
    ]],
      body: pdfRows,
      theme: "grid",
      styles: {
        fontSize: 8,
        cellPadding: 2.5,
        lineColor: [210, 215, 225],
        lineWidth: 0.15,
      },
      headStyles: {
        fillColor: [70, 92, 143],
        textColor: [255, 255, 255],
        fontStyle: "bold",
      },
    columnStyles: {
    4: { halign: "right" },
    5: { halign: "right" },
    },

    didParseCell: (cell) => {
    if (cell.section !== "body") return;

    const index = cell.row.index;

    // Summary rows start immediately after transactions
    if (index >= sortedRows.length) {
        cell.cell.styles.fontStyle = "bold";

        const summaryIndex = index - sortedRows.length;

        const colors = [
        [220, 248, 230], // Cash
        [225, 237, 255], // Bank
        [240, 230, 255], // UPI
        [255, 248, 220], // Cheque
        ];

        const isGrandTotal =
        index === pdfRows.length - 1;

        cell.cell.styles.fillColor = isGrandTotal
        ? [205, 225, 250]
        : colors[summaryIndex] || [245, 245, 245];

        return;
    }

    const item = sortedRows[index];

    // Highlight Cash and Bank amounts
    if (
        cell.column.index === 3 ||
        cell.column.index === 4
    ) {
        if (item?.payment_method === "Cash") {
        cell.cell.styles.textColor = [20, 125, 65];
        } else if (
        item?.payment_method === "Bank Transfer"
        ) {
        cell.cell.styles.textColor = [35, 85, 185];
        }
    }
    },

      margin: {
        left: 14,
        right: 14,
        bottom: 15,
      },
    });

    const summaryRows = [
      ["Cash", money(totals.cash)],
      ["Bank Transfer", money(totals.bank)],
      ["UPI", money(totals.upi)],
      ["Cheque", money(totals.cheque)],
      ["Other", money(totals.other)],
      ["TOTAL RECEIPT", money(totals.receipt)],
      ["TOTAL PAYMENT", money(totals.payment)],
      [
        "NET RECEIPT",
        money(totals.receipt - totals.payment),
      ],
    ];

    let summaryY =
      (doc.lastAutoTable?.finalY || 41) + 10;

    const pageHeight =
      doc.internal.pageSize.getHeight();

    if (summaryY + 70 > pageHeight - 12) {
      doc.addPage();
      summaryY = 17;
    }

    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(45, 65, 110);
    doc.text(
      "PAYMENT METHOD SUMMARY",
      14,
      summaryY
    );

    autoTable(doc, {
      startY: summaryY + 4,
      head: [["Payment Method", "Amount (Rs.)"]],
      body: summaryRows,
      theme: "grid",
      tableWidth: 120,
      margin: { left: 14 },
      styles: {
        fontSize: 9,
        cellPadding: 2.5,
      },
      headStyles: {
        fillColor: [70, 92, 143],
      },
      columnStyles: {
        1: { halign: "right" },
      },
      didParseCell: (cell) => {
        if (
          cell.section === "body" &&
          cell.row.index >= 5
        ) {
          cell.cell.styles.fillColor = [
            225, 235, 255
          ];
          cell.cell.styles.fontStyle = "bold";
        }
      },
    });

    const pages = doc.internal.getNumberOfPages();

    for (let i = 1; i <= pages; i++) {
      doc.setPage(i);
      doc.setFontSize(9);
      doc.setTextColor(120);
      doc.text(
        `Page ${i} of ${pages}`,
        doc.internal.pageSize.getWidth() - 14,
        doc.internal.pageSize.getHeight() - 8,
        { align: "right" }
      );
    }

    doc.save(
      `Receipt_Payment_${selectedDates.from}_to_${selectedDates.to}.pdf`
    );
  };

  return (
    <div className="w-full min-w-0 space-y-5">

      {/* Filters */}
      <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm sm:p-6">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div>
            <h2 className="text-xl font-bold text-gray-900">
              Receipt & Payment Report
            </h2>
            <p className="mt-1 text-sm text-gray-500">
              Customer-wise receipt details by payment method
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() =>
                setRefreshKey((value) => value + 1)
              }
              className="flex items-center gap-2 rounded-lg border border-gray-300 px-4 py-2.5 text-sm font-semibold hover:bg-gray-50"
            >
              <FiRefreshCw size={16} />
              Refresh
            </button>

            <button
              type="button"
              onClick={downloadPDF}
              disabled={
                loading ||
                !!error ||
                !validDates ||
                rangeTooLong ||
                !sortedRows.length
              }
              className="flex items-center gap-2 rounded-lg bg-red-100 px-4 py-2.5 text-sm font-semibold text-red-600 hover:bg-red-200 disabled:opacity-50"
            >
              <FiDownload size={16} />
              Download PDF
            </button>
          </div>
        </div>

        {/* Date mode */}
        <div className="mt-5 flex flex-wrap gap-2">
          {[
            ["today", "Today"],
            ["single", "Single Date"],
            ["range", "Date Range"],
          ].map(([value, label]) => (
            <button
              type="button"
              key={value}
              onClick={() => setDateMode(value)}
              className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
                dateMode === value
                  ? "bg-[#4B5EAA] text-white"
                  : "border border-gray-200 bg-gray-50 text-gray-600 hover:bg-gray-100"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Actual date inputs */}
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {dateMode === "single" && (
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-gray-600">
                Select Date
              </label>
              <input
                type="date"
                value={singleDate}
                onChange={(e) =>
                  setSingleDate(e.target.value)
                }
                className="w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm"
              />
            </div>
          )}

          {dateMode === "range" && (
            <>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-gray-600">
                  From Date
                </label>
                <input
                  type="date"
                  value={fromDate}
                  max={toDate || undefined}
                  onChange={(e) =>
                    setFromDate(e.target.value)
                  }
                  className="w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-gray-600">
                  To Date
                </label>
                <input
                  type="date"
                  value={toDate}
                  min={fromDate || undefined}
                  onChange={(e) =>
                    setToDate(e.target.value)
                  }
                  className="w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm"
                />
              </div>
            </>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-gray-600">
              Customer / Code
            </label>
            <div className="relative">
              <FiSearch
                size={16}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
              />
              <input
                type="text"
                value={search}
                onChange={(e) =>
                  setSearch(e.target.value)
                }
                placeholder="Search customer..."
                className="w-full rounded-lg border border-gray-300 py-2.5 pl-9 pr-3 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-gray-600">
              Payment Method
            </label>
            <select
              value={method}
              onChange={(e) =>
                setMethod(e.target.value)
              }
              className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm"
            >
              {PAYMENT_METHODS.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-gray-600">
              Sort
            </label>
            <select
              value={sortBy}
              onChange={(e) =>
                setSortBy(e.target.value)
              }
              className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm"
            >
              <option value="newest">Newest First</option>
              <option value="oldest">Oldest First</option>
              <option value="az">Customer A-Z</option>
              <option value="za">Customer Z-A</option>
              <option value="amount_high">
                Amount High-Low
              </option>
              <option value="amount_low">
                Amount Low-High
              </option>
            </select>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-gray-500">
            Selected: {dateLabel(selectedDates.from)}
            {" to "}
            {dateLabel(selectedDates.to)}
          </p>

          <button
            type="button"
            onClick={clearFilters}
            className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-50"
          >
            Clear Filters
          </button>
        </div>

        {!validDates && (
          <p className="mt-3 text-sm text-red-600">
            Select a valid date range.
          </p>
        )}

        {rangeTooLong && (
          <p className="mt-3 text-sm text-red-600">
            Maximum date range is 366 days.
          </p>
        )}

        {error && (
          <p className="mt-3 text-sm text-red-600">
            {error}
          </p>
        )}
      </div>

      {/* Payment summary */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-5">
        <StatCard
          title="Cash Total"
          value={totals.cash}
          color="text-green-700"
        />
        <StatCard
          title="Bank Transfer Total"
          value={totals.bank}
          color="text-blue-700"
        />
        <StatCard
          title="UPI Total"
          value={totals.upi}
          color="text-purple-700"
        />
        <StatCard
          title="Cheque Total"
          value={totals.cheque}
          color="text-amber-700"
        />
        <StatCard
          title="Grand Total Receipt"
          value={totals.receipt}
          color="text-[#4B5EAA]"
        />
      </div>

      {/* Details table */}
      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4 sm:p-6">
          <div>
            <h3 className="text-lg font-bold text-gray-900">
              Customer Receipt Details
            </h3>
            <p className="mt-1 text-xs text-gray-500">
              {sortedRows.length} matching transactions
            </p>
          </div>
        </div>

        {loading ? (
          <p className="py-12 text-center text-gray-500">
            Loading report...
          </p>
        ) : error || !validDates || rangeTooLong ? (
          <p className="py-12 text-center text-gray-500">
            Report unavailable. Check the filters.
          </p>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[950px] text-left text-sm">
                <thead className="bg-gray-50 text-xs uppercase text-gray-500">
                  <tr>
                    <th className="px-4 py-4">Code</th>
                    <th className="px-4 py-4">Customer</th>
                    <th className="px-4 py-4">Date</th>
                    <th className="px-4 py-4">Method</th>
                    <th className="px-4 py-4 text-right">
                      Receipt
                    </th>
                    <th className="px-4 py-4 text-right">
                      Payment
                    </th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-gray-100">
                  {pageRows.length ? (
                    pageRows.map((row) => (
                      <tr
                        key={row.id}
                        className="hover:bg-gray-50"
                      >
                        <td className="px-4 py-3">
                          {row.customer_id}
                        </td>
                        <td className="px-4 py-3 font-medium text-gray-900">
                          {row.customer_name}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {dateLabel(row.date)}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`rounded-full px-3 py-1 text-xs font-bold ${
                              METHOD_STYLES[
                                row.payment_method
                              ] || METHOD_STYLES.Other
                            }`}
                          >
                            {row.payment_method}
                          </span>
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-bold ${
                            row.payment_method === "Cash"
                              ? "text-green-700"
                              : row.payment_method ===
                                "Bank Transfer"
                              ? "text-blue-700"
                              : "text-gray-900"
                          }`}
                        >
                          ₹{money(row.receipt_amount)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {Number(row.payment_amount) > 0
                            ? `₹${money(row.payment_amount)}`
                            : "-"}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td
                        colSpan={7}
                        className="py-12 text-center text-gray-500"
                      >
                        No matching transactions.
                      </td>
                    </tr>
                  )}
                </tbody>


            <tfoot className="font-semibold">

            {/* Cash Total */}
            <tr className="border-t bg-green-50 text-green-800">
                <td colSpan={4} className="px-4 py-3">
                CASH TOTAL
                </td>
                <td className="px-4 py-3 text-right">
                ₹{money(totals.cash)}
                </td>
                <td />
            </tr>

            {/* Bank Transfer Total */}
            <tr className="border-t bg-blue-50 text-blue-800">
                <td colSpan={4} className="px-4 py-3">
                BANK TRANSFER TOTAL
                </td>
                <td className="px-4 py-3 text-right">
                ₹{money(totals.bank)}
                </td>
                <td />
            </tr>

            {/* UPI Total */}
            <tr className="border-t bg-purple-50 text-purple-800">
                <td colSpan={4} className="px-4 py-3">
                UPI TOTAL
                </td>
                <td className="px-4 py-3 text-right">
                ₹{money(totals.upi)}
                </td>
                <td />
            </tr>

            {/* Cheque Total */}
            <tr className="border-t bg-yellow-50 text-yellow-800">
                <td colSpan={4} className="px-4 py-3">
                CHEQUE TOTAL
                </td>
                <td className="px-4 py-3 text-right">
                ₹{money(totals.cheque)}
                </td>
                <td />
            </tr>

            {/* Other Total */}
            {totals.other > 0 && (
                <tr className="border-t bg-gray-50 text-gray-800">
                <td colSpan={4} className="px-4 py-3">
                    OTHER TOTAL
                </td>
                <td className="px-4 py-3 text-right">
                    ₹{money(totals.other)}
                </td>
                <td />
                </tr>
            )}

            {/* Grand Total */}
            <tr className="border-t-2 border-blue-300 bg-[#DCEBFF] font-bold text-[#465C8F]">
                <td colSpan={4} className="px-4 py-4">
                GRAND TOTAL
                </td>
                <td className="px-4 py-4 text-right">
                ₹{money(totals.receipt)}
                </td>
                <td className="px-4 py-4 text-right">
                ₹{money(totals.payment)}
                </td>
            </tr>

            </tfoot>

              </table>
            </div>

            {totalPages > 1 && (
              <div className="flex items-center justify-between gap-3 border-t px-4 py-4">
                <span className="text-sm text-gray-500">
                  Page {safePage} of {totalPages}
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() =>
                      setCurrentPage(safePage - 1)
                    }
                    className="rounded-lg border px-3 py-2 text-sm disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() =>
                      setCurrentPage(safePage + 1)
                    }
                    className="rounded-lg border px-3 py-2 text-sm disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Breakdown */}
      <div className="rounded-xl border border-gray-200 bg-white p-4 sm:p-6">
        <h3 className="mb-4 font-bold text-gray-900">
          Payment Method Breakdown
        </h3>

        {[
          ["Cash", totals.cash],
          ["Bank Transfer", totals.bank],
          ["UPI", totals.upi],
          ["Cheque", totals.cheque],
          ["Other", totals.other],
          ["TOTAL RECEIPT", totals.receipt],
          ["TOTAL PAYMENT", totals.payment],
          [
            "NET RECEIPT",
            totals.receipt - totals.payment,
          ],
        ].map(([label, value]) => (
          <div
            key={label}
            className="flex items-center justify-between gap-3 border-b border-gray-100 py-3 last:border-0"
          >
            <span className="text-sm font-medium text-gray-600">
              {label}
            </span>
            <span className="font-bold text-gray-900">
              ₹{money(value)}
            </span>
          </div>
        ))}

        <p className="mt-4 text-xs text-gray-500">
          Receipts include recorded invoice payments
          and advance receipts. Applying a previously
          received advance to an invoice is not counted
          again. Outgoing payments are not currently
          recorded by this report API.
        </p>
      </div>
    </div>
  );
}
