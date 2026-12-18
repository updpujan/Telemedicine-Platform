import { createClient } from 'redis';
import logger from '../../../../shared/utils/logger.js';

const redisClient = createClient({
  url: process.env.REDIS_URL || 'redis://localhost:6379',
});

redisClient.on('error', (err) => {
  logger.error('Redis client error', { error: err.message });
});

export default redisClient;
