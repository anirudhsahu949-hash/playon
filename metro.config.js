// ===========================================================================
// METRO CONFIG — PlayOn
//
// Why this file exists:
//   expo-router bundles EVERY screen under app/ through require.context.
//   So one native-only package, imported in one screen, brings down the
//   whole web build — even when you only wanted the admin panel in a
//   browser. A .web.tsx sibling doesn't help: the context still pulls the
//   native file into the web graph.
//
//   Fix: on web, swap native-only packages for a shim. Android and iOS
//   resolve exactly as before — nothing about the phone app changes.
//
//   When the next native-only package breaks the web build (notifee,
//   razorpay, view-shot), add it to WEB_SHIMS below with its own shim
//   file. Nothing else needs touching.
// ===========================================================================
const { getDefaultConfig } = require("expo/metro-config");
const path = require("path");

const config = getDefaultConfig(__dirname);

// package name  ->  file served in its place on web
const WEB_SHIMS = {
  "react-native-pager-view": path.resolve(__dirname, "shims/pager-view.web.js"),
};

const upstream = config.resolver.resolveRequest;

config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (platform === "web" && WEB_SHIMS[moduleName]) {
    return { type: "sourceFile", filePath: WEB_SHIMS[moduleName] };
  }
  return (upstream || context.resolveRequest)(context, moduleName, platform);
};

module.exports = config;
