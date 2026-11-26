using System.Collections.Concurrent;
using System.Runtime.InteropServices;
using System.Runtime.Versioning;

namespace Sanduq.Platform.SessionLock;

/// <summary>
/// macOS: уведомления Cocoa через P/Invoke в Objective-C runtime (<c>libobjc</c>), без сторонних библиотек.
/// <list type="bullet">
/// <item><c>NSDistributedNotificationCenter</c>: <c>com.apple.screenIsLocked</c>, доставка
///   <c>NSNotificationSuspensionBehaviorDeliverImmediately</c> — иначе AppKit придерживает уведомление,
///   пока приложение неактивно;</item>
/// <item><c>NSWorkspace.notificationCenter</c>: <c>NSWorkspaceWillSleepNotification</c> (сон) и
///   <c>NSWorkspaceSessionDidResignActiveNotification</c> (быстрое переключение пользователей).</item>
/// </list>
/// Наблюдатель — класс <c>SanduqSessionLockObserver</c>, создаваемый в runtime (<c>objc_allocateClassPair</c>)
/// с одним методом <c>sanduqNotification:</c>. Уведомления приходят через run loop главного потока —
/// создавать монитор при старте приложения (Avalonia крутит главный NSRunLoop).
/// Ошибка при подключении → <see cref="TryCreate"/> возвращает <c>null</c>, исключений нет.
/// </summary>
[SupportedOSPlatform("macos")]
public sealed class MacSessionLockMonitor : ISessionLockMonitor, IDisposable
{
    internal const string ScreenIsLocked = "com.apple.screenIsLocked";
    internal const string WorkspaceWillSleep = "NSWorkspaceWillSleepNotification";
    internal const string WorkspaceSessionDidResignActive = "NSWorkspaceSessionDidResignActiveNotification";

    private const string ObserverClassName = "SanduqSessionLockObserver";
    private const string AppKitPath = "/System/Library/Frameworks/AppKit.framework/AppKit";
    private const string FoundationPath = "/System/Library/Frameworks/Foundation.framework/Foundation";
    private const nuint DeliverImmediately = 4;   // NSNotificationSuspensionBehaviorDeliverImmediately

    private static readonly object ClassGate = new();
    private static readonly ConcurrentDictionary<IntPtr, MacSessionLockMonitor> Instances = new();
    // Делегат живёт всё время процесса: на него ссылается метод Objective-C-класса.
    private static readonly Native.NotificationImp Callback = OnNotification;
    private static IntPtr _observerClass;

    private readonly List<(IntPtr Center, IntPtr Name)> _registrations = [];
    private IntPtr _observer;
    private int _disposed;

    private MacSessionLockMonitor() { }

    public event EventHandler? Locked;

    public bool IsSupported => true;

    /// <summary>Подписаться; <c>null</c> — Objective-C runtime / Foundation недоступны.</summary>
    public static MacSessionLockMonitor? TryCreate()
    {
        var monitor = new MacSessionLockMonitor();
        try
        {
            NativeLibrary.TryLoad(FoundationPath, out _);
            NativeLibrary.TryLoad(AppKitPath, out _);
            var cls = ObserverClass();
            if (cls == IntPtr.Zero) return null;
            monitor._observer = Native.Send(Native.Send(cls, Native.Sel("alloc")), Native.Sel("init"));
            if (monitor._observer == IntPtr.Zero) return null;
            Instances[monitor._observer] = monitor;

            var distributedClass = Native.objc_getClass("NSDistributedNotificationCenter");
            if (distributedClass == IntPtr.Zero) { monitor.Dispose(); return null; }
            var distributed = Native.Send(distributedClass, Native.Sel("defaultCenter"));
            monitor.Add(distributed, ScreenIsLocked, distributedCenter: true);

            var workspaceClass = Native.objc_getClass("NSWorkspace");
            if (workspaceClass != IntPtr.Zero)
            {
                var workspace = Native.Send(workspaceClass, Native.Sel("sharedWorkspace"));
                var center = Native.Send(workspace, Native.Sel("notificationCenter"));
                monitor.Add(center, WorkspaceWillSleep, distributedCenter: false);
                monitor.Add(center, WorkspaceSessionDidResignActive, distributedCenter: false);
            }
            return monitor;
        }
        catch (Exception e) when (e is DllNotFoundException or EntryPointNotFoundException or MarshalDirectiveException)
        {
            monitor.Dispose();
            return null;
        }
    }

    /// <summary>Имена уведомлений, после которых хранилище блокируется.</summary>
    internal static bool ShouldLock(string? notificationName) =>
        notificationName is ScreenIsLocked or WorkspaceWillSleep or WorkspaceSessionDidResignActive;

    internal void OnNotificationName(string? name)
    {
        if (Volatile.Read(ref _disposed) == 0 && ShouldLock(name)) Locked?.Invoke(this, EventArgs.Empty);
    }

    private void Add(IntPtr center, string name, bool distributedCenter)
    {
        if (center == IntPtr.Zero) return;
        var nsName = Native.SendString(Native.Send(Native.objc_getClass("NSString"), Native.Sel("alloc")),
            Native.Sel("initWithUTF8String:"), name);
        if (nsName == IntPtr.Zero) return;
        if (distributedCenter)
            Native.SendVoid(center, Native.Sel("addObserver:selector:name:object:suspensionBehavior:"),
                _observer, Native.Sel("sanduqNotification:"), nsName, IntPtr.Zero, DeliverImmediately);
        else
            Native.SendVoid(center, Native.Sel("addObserver:selector:name:object:"),
                _observer, Native.Sel("sanduqNotification:"), nsName, IntPtr.Zero);
        lock (_registrations) _registrations.Add((center, nsName));
    }

    private static IntPtr ObserverClass()
    {
        lock (ClassGate)
        {
            if (_observerClass != IntPtr.Zero) return _observerClass;
            var existing = Native.objc_getClass(ObserverClassName);
            if (existing != IntPtr.Zero) return _observerClass = existing;
            var nsObject = Native.objc_getClass("NSObject");
            if (nsObject == IntPtr.Zero) return IntPtr.Zero;
            var cls = Native.objc_allocateClassPair(nsObject, ObserverClassName, 0);
            if (cls == IntPtr.Zero) return IntPtr.Zero;
            // "v@:@" — void, self, _cmd, NSNotification*.
            Native.class_addMethod(cls, Native.Sel("sanduqNotification:"),
                Marshal.GetFunctionPointerForDelegate(Callback), "v@:@");
            Native.objc_registerClassPair(cls);
            return _observerClass = cls;
        }
    }

    /// <summary>Вызов из Objective-C: исключение не должно уйти в нативный код.</summary>
    private static void OnNotification(IntPtr self, IntPtr cmd, IntPtr notification)
    {
        try
        {
            if (!Instances.TryGetValue(self, out var monitor) || notification == IntPtr.Zero) return;
            var name = Native.Send(notification, Native.Sel("name"));
            var utf8 = name == IntPtr.Zero ? IntPtr.Zero : Native.Send(name, Native.Sel("UTF8String"));
            monitor.OnNotificationName(utf8 == IntPtr.Zero ? null : Marshal.PtrToStringUTF8(utf8));
        }
        catch (Exception)
        {
            // Нечего сделать: событие потеряно, процесс не падает из-за подписчика.
        }
    }

    public void Dispose()
    {
        if (Interlocked.Exchange(ref _disposed, 1) != 0) return;
        if (_observer == IntPtr.Zero) return;
        (IntPtr Center, IntPtr Name)[] registrations;
        lock (_registrations) { registrations = [.. _registrations]; _registrations.Clear(); }
        foreach (var center in registrations.Select(r => r.Center).Distinct())
            Native.SendVoid(center, Native.Sel("removeObserver:"), _observer);
        foreach (var (_, name) in registrations) Native.SendVoid(name, Native.Sel("release"));
        Instances.TryRemove(_observer, out _);
        Native.SendVoid(_observer, Native.Sel("release"));
        _observer = IntPtr.Zero;
    }

    private static class Native
    {
        private const string ObjC = "/usr/lib/libobjc.A.dylib";

        [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
        public delegate void NotificationImp(IntPtr self, IntPtr cmd, IntPtr notification);

        public static IntPtr Sel(string name) => sel_registerName(name);

        [DllImport(ObjC)] public static extern IntPtr objc_getClass([MarshalAs(UnmanagedType.LPUTF8Str)] string name);
        [DllImport(ObjC)] private static extern IntPtr sel_registerName([MarshalAs(UnmanagedType.LPUTF8Str)] string name);
        [DllImport(ObjC)] public static extern IntPtr objc_allocateClassPair(IntPtr superclass,
            [MarshalAs(UnmanagedType.LPUTF8Str)] string name, nuint extraBytes);
        [DllImport(ObjC)] public static extern void objc_registerClassPair(IntPtr cls);
        [DllImport(ObjC)] [return: MarshalAs(UnmanagedType.U1)]
        public static extern bool class_addMethod(IntPtr cls, IntPtr sel, IntPtr imp, [MarshalAs(UnmanagedType.LPUTF8Str)] string types);

        // objc_msgSend вызывается с точной сигнатурой метода (обязательно на arm64).
        [DllImport(ObjC, EntryPoint = "objc_msgSend")] public static extern IntPtr Send(IntPtr receiver, IntPtr sel);
        [DllImport(ObjC, EntryPoint = "objc_msgSend")] public static extern IntPtr SendString(IntPtr receiver, IntPtr sel,
            [MarshalAs(UnmanagedType.LPUTF8Str)] string value);
        [DllImport(ObjC, EntryPoint = "objc_msgSend")] public static extern void SendVoid(IntPtr receiver, IntPtr sel);
        [DllImport(ObjC, EntryPoint = "objc_msgSend")] public static extern void SendVoid(IntPtr receiver, IntPtr sel, IntPtr a);
        [DllImport(ObjC, EntryPoint = "objc_msgSend")] public static extern void SendVoid(IntPtr receiver, IntPtr sel,
            IntPtr observer, IntPtr selector, IntPtr name, IntPtr obj);
        [DllImport(ObjC, EntryPoint = "objc_msgSend")] public static extern void SendVoid(IntPtr receiver, IntPtr sel,
            IntPtr observer, IntPtr selector, IntPtr name, IntPtr obj, nuint suspensionBehavior);
    }
}
