import themeConfig from '../config/themeConfig.json';

type ThemeType = keyof typeof themeConfig.themes;

// Guarda el tema elegido y lo marca en la clase de body. Los colores viven en index.css:
// hasta la entrega E solo hay un aspecto, así que el tema claro se guarda pero no se ve.
export const themeService = {
  setTheme: function (theme: ThemeType) {
    localStorage.setItem('userTheme', theme);
    document.body.classList.toggle('light-theme', theme === 'light');
    document.body.classList.toggle('dark-theme', theme !== 'light');
  },

  resetToDefault: function () {
    this.setTheme(this.getCurrentTheme());
  },

  getCurrentTheme: function (): ThemeType {
    const savedTheme = localStorage.getItem('userTheme') as ThemeType;
    if (savedTheme && savedTheme in themeConfig.themes) {
      return savedTheme;
    }
    return 'dark';
  },
};

export default themeService;
