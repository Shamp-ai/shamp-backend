"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.default = ScheduleUpcoming;
const jsx_runtime_1 = require("react/jsx-runtime");
const EmailLayout_1 = __importDefault(require("../components/EmailLayout"));
const components_1 = require("@react-email/components");
const PrimaryButton_1 = __importDefault(require("../components/PrimaryButton"));
function ScheduleUpcoming({ testName, personaName, runTime, scheduleLink }) {
    return ((0, jsx_runtime_1.jsxs)(EmailLayout_1.default, { previewText: "Your scheduled test run is starting soon", headerTitle: "Scheduled test run", children: [(0, jsx_runtime_1.jsx)(components_1.Text, { style: { fontSize: "16px", lineHeight: 1.5 }, children: "Hi there," }), (0, jsx_runtime_1.jsxs)(components_1.Text, { style: { fontSize: "16px", lineHeight: 1.5 }, children: ["Your scheduled test run for ", (0, jsx_runtime_1.jsx)("strong", { children: testName }), " with persona ", (0, jsx_runtime_1.jsx)("strong", { children: personaName }), " is starting in 30\u00A0minutes."] }), (0, jsx_runtime_1.jsxs)(components_1.Text, { style: { fontSize: "16px", lineHeight: 1.5 }, children: ["Scheduled time: ", runTime] }), (0, jsx_runtime_1.jsx)(PrimaryButton_1.default, { href: scheduleLink, children: "View schedule details" })] }));
}
