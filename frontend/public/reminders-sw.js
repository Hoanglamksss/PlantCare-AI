self.addEventListener('push', event => {
  event.waitUntil(self.registration.showNotification('PlantCare', {
    body: 'Bạn có nhắc lịch chăm sóc. Mở PlantCare để xem.', tag: 'plantcare-reminder'
  }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(clients.openWindow('/#notifications'));
});
