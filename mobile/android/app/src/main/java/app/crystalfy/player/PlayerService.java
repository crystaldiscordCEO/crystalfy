package app.crystalfy.player;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.drawable.Icon;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.util.Log;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

public final class PlayerService extends Service {
    interface Remote {
        void press(String name, Object value);
    }

    static Remote remote;
    private static PlayerService live;
    private static JSONObject wanted;

    private static final String CHANNEL = "player";
    private static final int NOTE = 1;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService loader = Executors.newSingleThreadExecutor();
    private final BroadcastReceiver unplugged = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            press("pause", null);
        }
    };
    private MediaSession session;
    private PowerManager.WakeLock awake;
    private JSONObject song = new JSONObject();
    private String artUrl = "";
    private Bitmap art;

    static void show(Context context, JSONObject song) {
        wanted = song;
        if (live != null) {
            live.paint(song);
            return;
        }
        if (!song.optBoolean("playing")) return;
        try {
            context.startForegroundService(new Intent(context, PlayerService.class));
        } catch (IllegalStateException e) {
            Log.w("Crystalfy", "service", e);
        }
    }

    private static void press(String name, Object value) {
        if (remote != null) remote.press(name, value);
    }

    @Override
    public void onCreate() {
        super.onCreate();
        live = this;
        NotificationChannel channel = new NotificationChannel(CHANNEL, "Плеер", NotificationManager.IMPORTANCE_LOW);
        channel.setShowBadge(false);
        getSystemService(NotificationManager.class).createNotificationChannel(channel);
        awake = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "crystalfy:player");
        awake.setReferenceCounted(false);
        session = new MediaSession(this, "Crystalfy");
        session.setCallback(new MediaSession.Callback() {
            @Override
            public void onPlay() {
                press("play", null);
            }

            @Override
            public void onPause() {
                press("pause", null);
            }

            @Override
            public void onStop() {
                press("pause", null);
            }

            @Override
            public void onSkipToNext() {
                press("next", null);
            }

            @Override
            public void onSkipToPrevious() {
                press("prev", null);
            }

            @Override
            public void onSeekTo(long position) {
                press("seek", position / 1000.0);
            }
        });
        session.setActive(true);
        IntentFilter noisy = new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY);
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(unplugged, noisy, RECEIVER_NOT_EXPORTED);
        else registerReceiver(unplugged, noisy);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int id) {
        String action = intent == null ? null : intent.getAction();
        if (action != null) press(action, null);
        paint(wanted == null ? song : wanted);
        if (intent == null) stopSelf();
        return START_NOT_STICKY;
    }

    private void paint(JSONObject next) {
        song = next;
        boolean playing = song.optBoolean("playing");
        if (playing) awake.acquire(30 * 60 * 1000L);
        else if (awake.isHeld()) awake.release();
        loadArt(song.optString("art"));

        long length = (long) (song.optDouble("duration", 0) * 1000);
        MediaMetadata.Builder about = new MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, song.optString("title"))
                .putString(MediaMetadata.METADATA_KEY_ARTIST, song.optString("artist"))
                .putLong(MediaMetadata.METADATA_KEY_DURATION, length > 0 ? length : -1);
        if (art != null) about.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, art);
        session.setMetadata(about.build());
        session.setPlaybackState(new PlaybackState.Builder()
                .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE
                        | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS | PlaybackState.ACTION_SEEK_TO)
                .setState(playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED,
                        (long) (song.optDouble("position", 0) * 1000), playing ? 1f : 0f)
                .build());
        post(note(playing));
    }

    private void post(Notification note) {
        try {
            if (Build.VERSION.SDK_INT >= 29) startForeground(NOTE, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            else startForeground(NOTE, note);
        } catch (IllegalStateException e) {
            Log.w("Crystalfy", "foreground", e);
        }
    }

    private Notification note(boolean playing) {
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Builder(this, CHANNEL)
                .setSmallIcon(R.drawable.ic_note)
                .setLargeIcon(art)
                .setContentTitle(song.optString("title"))
                .setContentText(song.optString("artist"))
                .setContentIntent(open)
                .setOngoing(playing)
                .setShowWhen(false)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .addAction(button(R.drawable.ic_prev, "Назад", "prev"))
                .addAction(playing ? button(R.drawable.ic_pause, "Пауза", "pause") : button(R.drawable.ic_play, "Играть", "play"))
                .addAction(button(R.drawable.ic_next, "Вперед", "next"))
                .setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken()).setShowActionsInCompactView(0, 1, 2))
                .build();
    }

    private Notification.Action button(int icon, String title, String action) {
        Intent intent = new Intent(this, PlayerService.class).setAction(action);
        PendingIntent pending = PendingIntent.getForegroundService(this, 0, intent, PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Action.Builder(Icon.createWithResource(this, icon), title, pending).build();
    }

    private void loadArt(String url) {
        if (url.equals(artUrl)) return;
        artUrl = url;
        art = null;
        if (!url.startsWith("https://")) return;
        loader.execute(() -> {
            Bitmap loaded = null;
            try {
                byte[] data = Net.read(Net.open(url).getInputStream());
                BitmapFactory.Options size = new BitmapFactory.Options();
                size.inJustDecodeBounds = true;
                BitmapFactory.decodeByteArray(data, 0, data.length, size);
                size.inSampleSize = Math.max(1, Integer.highestOneBit(Math.max(1, size.outWidth / 400)));
                size.inJustDecodeBounds = false;
                loaded = BitmapFactory.decodeByteArray(data, 0, data.length, size);
            } catch (Exception e) {
                Log.w("Crystalfy", "art", e);
            }
            Bitmap ready = loaded;
            main.post(() -> {
                if (ready == null || live != this || !url.equals(artUrl)) return;
                art = ready;
                paint(song);
            });
        });
    }

    @Override
    public void onTaskRemoved(Intent root) {
        stopSelf();
    }

    @Override
    public void onDestroy() {
        live = null;
        wanted = null;
        unregisterReceiver(unplugged);
        if (awake.isHeld()) awake.release();
        session.release();
        loader.shutdownNow();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
