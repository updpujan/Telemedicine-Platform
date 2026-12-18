import { io } from 'socket.io-client';
import logger from '../../shared/utils/logger.js';

const socket = io('http://localhost:5000');

socket.on('connect', () => {
  logger.info('Connected to chat server', { socketId: socket.id });
});

socket.on('disconnect', () => {
  logger.info('Disconnected from chat server');
});
