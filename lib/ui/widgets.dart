import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../models.dart';
import 'theme.dart';

class CategoryChip extends StatelessWidget {
  const CategoryChip(this.category, {super.key, this.dense = false});
  final MailCategory category;
  final bool dense;

  @override
  Widget build(BuildContext context) {
    final c = BreezeTheme.categoryColor(category);
    return Container(
      padding: EdgeInsets.symmetric(horizontal: dense ? 8 : 10, vertical: dense ? 3 : 5),
      decoration: BoxDecoration(color: c.withValues(alpha: 0.14), borderRadius: BorderRadius.circular(999)),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        Icon(BreezeTheme.categoryIcon(category), size: dense ? 12 : 14, color: c),
        const SizedBox(width: 5),
        Text(category.label, style: TextStyle(color: c, fontSize: dense ? 11 : 12, fontWeight: FontWeight.w600)),
      ]),
    );
  }
}

class SenderAvatar extends StatelessWidget {
  const SenderAvatar({super.key, required this.name, required this.seed, this.size = 42});
  final String name;
  final String seed;
  final double size;

  @override
  Widget build(BuildContext context) {
    final palette = [
      const [Color(0xFF2E9BFF), Color(0xFF7B61FF)],
      const [Color(0xFFFF8A3D), Color(0xFFFF5C8A)],
      const [Color(0xFF00B894), Color(0xFF00C2B8)],
      const [Color(0xFFB45CFF), Color(0xFF2E9BFF)],
      const [Color(0xFFF2B705), Color(0xFFFF8A3D)],
    ];
    final colors = palette[seed.hashCode.abs() % palette.length];
    final letter = name.trim().isEmpty ? '?' : name.trim().characters.first.toUpperCase();
    return Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: BoxDecoration(shape: BoxShape.circle, gradient: LinearGradient(colors: colors)),
      child: Text(letter, style: TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: size * 0.42)),
    );
  }
}

String friendlyDate(DateTime d) {
  final now = DateTime.now();
  if (d.year == now.year && d.month == now.month && d.day == now.day) return DateFormat.Hm().format(d);
  if (now.difference(d).inDays < 7) return DateFormat.E().add_Hm().format(d);
  if (d.year == now.year) return DateFormat('d MMM').format(d);
  return DateFormat('d MMM yyyy').format(d);
}

class SectionCard extends StatelessWidget {
  const SectionCard({super.key, required this.title, this.icon, required this.children, this.trailing});
  final String title;
  final IconData? icon;
  final List<Widget> children;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    return Card(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(20, 18, 20, 18),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            if (icon != null) ...[Icon(icon, size: 20, color: t.colorScheme.primary), const SizedBox(width: 10)],
            Expanded(child: Text(title, style: t.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700))),
            if (trailing != null) trailing!,
          ]),
          const SizedBox(height: 14),
          ...children,
        ]),
      ),
    );
  }
}

class EmptyState extends StatelessWidget {
  const EmptyState({super.key, required this.icon, required this.title, required this.message, this.action});
  final IconData icon;
  final String title;
  final String message;
  final Widget? action;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(32),
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          Container(
            padding: const EdgeInsets.all(22),
            decoration: BoxDecoration(shape: BoxShape.circle, color: t.colorScheme.primaryContainer.withValues(alpha: 0.6)),
            child: Icon(icon, size: 40, color: t.colorScheme.primary),
          ),
          const SizedBox(height: 18),
          Text(title, style: t.textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w700), textAlign: TextAlign.center),
          const SizedBox(height: 8),
          ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 380),
            child: Text(message, textAlign: TextAlign.center, style: t.textTheme.bodyMedium?.copyWith(color: t.colorScheme.onSurfaceVariant)),
          ),
          if (action != null) ...[const SizedBox(height: 20), action!],
        ]),
      ),
    );
  }
}
