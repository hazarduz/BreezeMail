import 'package:flutter/material.dart';

import '../models.dart';

class BreezeTheme {
  static const seed = Color(0xFF2E9BFF); // breezy sky blue

  static ThemeData build(Brightness b) {
    final scheme = ColorScheme.fromSeed(seedColor: seed, brightness: b, dynamicSchemeVariant: DynamicSchemeVariant.vibrant);
    final dark = b == Brightness.dark;
    return ThemeData(
      useMaterial3: true,
      colorScheme: scheme,
      brightness: b,
      scaffoldBackgroundColor: dark ? const Color(0xFF0E1116) : const Color(0xFFF5F7FB),
      visualDensity: VisualDensity.standard,
      cardTheme: CardThemeData(
        elevation: 0,
        margin: EdgeInsets.zero,
        color: dark ? const Color(0xFF171B22) : Colors.white,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(20),
          side: BorderSide(color: scheme.outlineVariant.withValues(alpha: dark ? 0.35 : 0.5)),
        ),
      ),
      appBarTheme: AppBarTheme(
        backgroundColor: Colors.transparent,
        surfaceTintColor: Colors.transparent,
        scrolledUnderElevation: 0,
        titleTextStyle: TextStyle(fontSize: 22, fontWeight: FontWeight.w700, color: scheme.onSurface, letterSpacing: -0.3),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: dark ? const Color(0xFF1C222B) : const Color(0xFFEFF2F8),
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(16), borderSide: BorderSide.none),
        contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
      ),
      chipTheme: ChipThemeData(shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12))),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 14),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 14),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
        ),
      ),
      navigationBarTheme: NavigationBarThemeData(
        backgroundColor: dark ? const Color(0xFF12161C) : Colors.white,
        indicatorColor: scheme.primaryContainer,
        labelBehavior: NavigationDestinationLabelBehavior.alwaysShow,
      ),
      navigationRailTheme: NavigationRailThemeData(
        backgroundColor: dark ? const Color(0xFF12161C) : Colors.white,
        indicatorColor: scheme.primaryContainer,
      ),
      dividerTheme: DividerThemeData(color: scheme.outlineVariant.withValues(alpha: 0.4)),
      snackBarTheme: const SnackBarThemeData(behavior: SnackBarBehavior.floating),
    );
  }

  static const brandGradient = LinearGradient(
    colors: [Color(0xFF2E9BFF), Color(0xFF7B61FF), Color(0xFF00C2B8)],
    begin: Alignment.topLeft,
    end: Alignment.bottomRight,
  );

  static Color categoryColor(MailCategory c) => switch (c) {
        MailCategory.reviewCode => const Color(0xFFFF8A3D),
        MailCategory.gameDemo => const Color(0xFF00B894),
        MailCategory.pressRelease => const Color(0xFF2E9BFF),
        MailCategory.eventInvite => const Color(0xFFB45CFF),
        MailCategory.coverageRequest => const Color(0xFFFF5C8A),
        MailCategory.newsletter => const Color(0xFF8D99AE),
        MailCategory.sale => const Color(0xFFF2B705),
        MailCategory.other => const Color(0xFF6C7A89),
      };

  static IconData categoryIcon(MailCategory c) => switch (c) {
        MailCategory.reviewCode => Icons.vpn_key_rounded,
        MailCategory.gameDemo => Icons.sports_esports_rounded,
        MailCategory.pressRelease => Icons.campaign_rounded,
        MailCategory.eventInvite => Icons.event_rounded,
        MailCategory.coverageRequest => Icons.record_voice_over_rounded,
        MailCategory.newsletter => Icons.newspaper_rounded,
        MailCategory.sale => Icons.local_offer_rounded,
        MailCategory.other => Icons.mail_outline_rounded,
      };
}
