(function () {
  var STORAGE_KEY = "arcade-theme";
  var root = document.documentElement;
  var button = document.getElementById("theme-toggle");
  if (!button) return;

  var label = button.querySelector(".theme-label");
  var media = window.matchMedia
    ? window.matchMedia("(prefers-color-scheme: dark)")
    : null;

  function effectiveTheme() {
    var explicit = root.getAttribute("data-theme");
    if (explicit === "light" || explicit === "dark") {
      return explicit;
    }
    return media && media.matches ? "dark" : "light";
  }

  function updateButton() {
    var current = effectiveTheme();
    var next = current === "dark" ? "light" : "dark";
    if (label) {
      label.textContent = next === "dark" ? "Dark" : "Light";
    }
    button.setAttribute("aria-label", "Switch to " + next + " mode");
    button.setAttribute("aria-pressed", current === "dark" ? "true" : "false");
  }

  button.addEventListener("click", function () {
    var next = effectiveTheme() === "dark" ? "light" : "dark";
    root.setAttribute("data-theme", next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch (e) {}
    updateButton();
  });

  if (media) {
    var onChange = function () {
      if (!root.getAttribute("data-theme")) {
        updateButton();
      }
    };
    if (media.addEventListener) {
      media.addEventListener("change", onChange);
    } else if (media.addListener) {
      media.addListener(onChange);
    }
  }

  updateButton();
})();
