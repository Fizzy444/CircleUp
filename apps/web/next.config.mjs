const extraDevOrigins = (process.env.ALLOWED_DEV_ORIGINS || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

export default {
  devIndicators: false,
  allowedDevOrigins: ["192.168.1.4", "10.177.74.78", ...extraDevOrigins],
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination:
          (process.env.API_URL || "http://127.0.0.1:4000") + "/:path*",
      },
    ];
  },
};
