module.exports = {
  content: ["./app/**/*.{js,jsx}", "./screen.jsx"],
  presets: [require("nativewind/preset")],
  theme: {
    extend: { colors: { paper: "#faf8f2", ink: "#202823", pine: "#19583e" } },
  },
};
