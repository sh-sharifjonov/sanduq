// navigator.clipboard needs a focused page; execCommand does not.
document.addEventListener('copy', (e) => {
  e.preventDefault();
  e.clipboardData?.setData('text/plain', '');
});
document.execCommand('copy');
